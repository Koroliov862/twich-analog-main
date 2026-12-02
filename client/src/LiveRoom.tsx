import { useEffect, useRef, useState } from 'react'
import { Chat } from './Chat'
import { Stream } from './Stream'

export function LiveRoom({ token, room }: { token: string; room: string }) {
  const [ws, setWs] = useState<WebSocket | null>(null)
  const wsRef = useRef<WebSocket | null>(null)
  const reconnectTimeout = useRef<any>(null)

  useEffect(() => {
    let isClosedManually = false

    const connect = () => {
      const isLocal = window.location.hostname === 'localhost' || window.location.hostname === '127.0.0.1'
      const host = isLocal ? '127.0.0.1:8001' : window.location.host.replace('5173', '8001')
      const protocol = isLocal ? 'ws://' : 'wss://'
      const url = `${protocol}${host}/ws?room=${encodeURIComponent(room)}&token=${encodeURIComponent(token)}`

      console.log('🔌 Попытка подключения WebSocket...')
      const socket = new WebSocket(url)
      wsRef.current = socket

      socket.onopen = () => {
        console.log('✅ WebSocket connected')
        setWs(socket)
      }

      socket.onclose = () => {
        console.log('❌ WebSocket closed. Переподключение через 3 секунды...')
        setWs(null)
        if (!isClosedManually) {
          reconnectTimeout.current = setTimeout(connect, 3000)
        }
      }

      socket.onerror = (e) => console.error('WebSocket error', e)
    }

    connect()

    return () => {
      isClosedManually = true
      if (reconnectTimeout.current) clearTimeout(reconnectTimeout.current)
      if (wsRef.current) wsRef.current.close()
    }
  }, [token, room])

  return (
    <div className="live-room-container">
      <div className="stream-area">
        {ws ? <Stream ws={ws} /> : <div style={{color: 'white', padding: '20px'}}>Подключение к трансляции...</div>}
      </div>
      <div className="chat-area">
        {ws ? <Chat ws={ws} room={room} /> : <div style={{color: 'white', padding: '20px'}}>Подключение к чату...</div>}
      </div>
    </div>
  )
}