import { useEffect, useState, useRef } from 'react'

type ChatMessage = {
  type: string
  room: string
  user_id?: number
  email?: string
  text: string
  timestamp: string
}

export function Chat({ ws, room }: { ws: WebSocket | null; room: string }) {
  const [messages, setMessages] = useState<ChatMessage[]>([])
  const [text, setText] = useState('')
  const [connected, setConnected] = useState(false)
  const [showSuggestions, setShowSuggestions] = useState(false)
  const [suggestions, setSuggestions] = useState<string[]>([])
  const inputRef = useRef<HTMLInputElement | null>(null)

  useEffect(() => {
    if (!ws) return
    setConnected(ws.readyState === WebSocket.OPEN)

    const handleMessage = (event: MessageEvent) => {
      try {
        const msg = JSON.parse(event.data)
        // Нас интересуют только обычные сообщения и системные
        if (msg.type === 'message' || msg.type === 'system') {
          setMessages((prev) => [...prev.slice(-200), msg])
        }
      } catch {}
    }

    const handleOpen = () => setConnected(true)
    const handleClose = () => setConnected(false)

    ws.addEventListener('message', handleMessage)
    ws.addEventListener('open', handleOpen)
    ws.addEventListener('close', handleClose)

    return () => {
      ws.removeEventListener('message', handleMessage)
      ws.removeEventListener('open', handleOpen)
      ws.removeEventListener('close', handleClose)
    }
  }, [ws])

  // Собираем пользователей для @подсказок
  useEffect(() => {
    const emails = messages
      .filter((m) => m.type === 'message' && m.email)
      .map((m) => m.email as string)
    setSuggestions(Array.from(new Set(emails)))
  }, [messages])

  const handleInputChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const val = e.target.value
    setText(val)
    const match = val.match(/@(\w*)$/)
    setShowSuggestions(!!match)
  }

  const selectSuggestion = (email: string) => {
    const newText = text.replace(/@(\w*)$/, `@${email} `)
    setText(newText)
    setShowSuggestions(false)
    inputRef.current?.focus()
  }

  const send = (e: React.FormEvent) => {
    e.preventDefault()
    if (!ws || ws.readyState !== WebSocket.OPEN) return
    const t = text.trim()
    if (!t) return
    ws.send(JSON.stringify({ type: 'chat', text: t }))
    setText('')
    setShowSuggestions(false)
  }

  const renderMessageText = (txt: string) => {
    const parts = txt.split(/(@[^\s]+)/g)
    return parts.map((part, index) => {
      if (part.startsWith('@')) {
        return <span key={index} style={{ color: '#a970ff', fontWeight: 'bold' }}>{part}</span>
      }
      return <span key={index}>{part}</span>
    })
  }

  return (
    <div className="chat" style={{ height: '100%' }}>
      <div className="chat-header">
        Чат «{room}» {connected ? '🟢' : '🔴'}
      </div>
      <div className="chat-messages">
        {messages.map((m, i) => (
          <div key={i} className={m.type === 'system' ? 'chat-system' : 'chat-msg'}>
            {m.type === 'system' ? (
              <em>{m.text}</em>
            ) : (
              <>
                <b>{m.email ?? `#${m.user_id}`}:</b>{' '}
                {renderMessageText(m.text)}
              </>
            )}
          </div>
        ))}
      </div>
      <form onSubmit={send} className="chat-form" style={{ position: 'relative' }}>
        <input
          ref={inputRef}
          value={text}
          onChange={handleInputChange}
          placeholder="Сообщение..."
          maxLength={500}
        />
        <button disabled={!connected}>Отправить</button>
        {showSuggestions && suggestions.length > 0 && (
          <ul className="suggestions-list">
            {suggestions.map((email) => (
              <li key={email} onClick={() => selectSuggestion(email)}>
                {email}
              </li>
            ))}
          </ul>
        )}
      </form>
    </div>
  )
}