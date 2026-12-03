import { useEffect, useRef, useState } from 'react'
import { Chat } from './Chat'
import { Stream } from './Stream'

export function LiveRoom({ token, room }: { token: string; room: string }) {
  const [ws, setWs] = useState<WebSocket | null>(null)
  const wsRef = useRef<WebSocket | null>(null)
  const reconnectTimeout = useRef<any>(null)

    useEffect(() => {
    let socket: WebSocket | null = null
    let reconnectTimeout: number | null = null
    let pingInterval: number | null = null
    let isMounted = true

    const connect = () => {
      if (!isMounted) return
      console.log('🔌 Попытка подключения WebSocket...')

      const isLocal = window.location.hostname === 'localhost' || window.location.hostname === '127.0.0.1'
      const host = isLocal ? '127.0.0.1:8001' : window.location.host.replace('5173', '8001')
      const protocol = window.location.protocol === 'https:' ? 'wss://' : 'ws://'
      const wsUrl = `${protocol}${host}/ws?room=${encodeURIComponent(room)}&token=${encodeURIComponent(token)}`

      socket = new WebSocket(wsUrl)

      socket.onopen = () => {
        if (!isMounted) return
        console.log('✅ WebSocket connected')
        setWs(socket)

        // Пингуем сервер каждые 20 сек, чтобы Dev Tunnel не закрывал сокет по таймауту
        pingInterval = window.setInterval(() => {
          if (socket?.readyState === WebSocket.OPEN) {
            socket.send(JSON.stringify({ type: 'ping' }))
          }
        }, 20000)
      }

      socket.onclose = (e) => {
        console.log(`❌ WebSocket closed (код: ${e.code}). Переподключение через 3 секунды...`)
        if (pingInterval) clearInterval(pingInterval)
        if (!isMounted) return
        setWs(null)
        reconnectTimeout = window.setTimeout(connect, 3000)
      }

      socket.onerror = (err) => {
        console.error('WebSocket error:', err)
      }
    }

    connect()

    return () => {
      isMounted = false
      if (pingInterval) clearInterval(pingInterval)
      if (reconnectTimeout) clearTimeout(reconnectTimeout)
      if (socket) {
        socket.onclose = null // Не запускаем переподключение при штатном закрытии
        socket.close()
      }
    }
  }, [room, token])

  return (
    <div className="live-room-container">
      <div className="stream-area">
        <Stream ws={ws} />
      </div>
      <div className="chat-area">
        {ws ? <Chat ws={ws} room={room} /> : <div style={{color: 'white', padding: '20px'}}>Подключение к чату...</div>}
      </div>
    </div>
  )
}
