import { useEffect, useRef, useState } from 'react'

const turnUsername = import.meta.env.VITE_TURN_USERNAME
const turnCredential = import.meta.env.VITE_TURN_CREDENTIAL

const rtcConfig: RTCConfiguration = {
  iceServers: [
    { urls: 'stun:stun.l.google.com:19302' },
    { urls: 'stun:stun.relay.metered.ca:80' },
    ...(turnUsername && turnCredential
      ? [
          {
            urls: 'turn:global.relay.metered.ca:80',
            username: turnUsername,
            credential: turnCredential,
          },
          {
            urls: 'turn:global.relay.metered.ca:80?transport=tcp',
            username: turnUsername,
            credential: turnCredential,
          },
          {
            urls: 'turn:global.relay.metered.ca:443',
            username: turnUsername,
            credential: turnCredential,
          },
          {
            urls: 'turns:global.relay.metered.ca:443?transport=tcp',
            username: turnUsername,
            credential: turnCredential,
          },
        ]
      : []),
  ],
}



const generateId = () => {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID()
  }
  return Math.random().toString(36).substring(2) + Date.now().toString(36)
}

const canStream = typeof navigator !== 'undefined' && !!navigator.mediaDevices?.getDisplayMedia

type Role = 'none' | 'streamer' | 'viewer'

export function Stream({ ws }: { ws: WebSocket | null }) {
  const [role, setRole] = useState<Role>('none')
  const [viewerCount, setViewerCount] = useState(0)

  const localVideoRef = useRef<HTMLVideoElement | null>(null)
  const remoteVideoRef = useRef<HTMLVideoElement | null>(null)
  
  const peerConnections = useRef<Map<string, RTCPeerConnection>>(new Map())
  const localStreamRef = useRef<MediaStream | null>(null)
  const viewerIdRef = useRef<string>(generateId())
  const peerIdRef = useRef<string>(generateId())
  
  // Очередь для ICE-кандидатов, которые пришли слишком рано
  const iceQueues = useRef<Map<string, RTCIceCandidateInit[]>>(new Map())

  const createAndSendOffer = async (viewerId: string) => {
    if (!ws || !localStreamRef.current) return
    
    console.log('ICE SERVERS:', JSON.stringify(rtcConfig.iceServers))
    const pc = new RTCPeerConnection(rtcConfig)
    peerConnections.current.set(viewerId, pc)
    iceQueues.current.set(viewerId, [])

    localStreamRef.current.getTracks().forEach(track => {
      pc.addTrack(track, localStreamRef.current!)
    })

    pc.onicecandidate = (e) => {
      if (e.candidate && ws.readyState === WebSocket.OPEN) {
        ws.send(JSON.stringify({
          type: 'webrtc-ice',
          sdp: JSON.stringify(e.candidate),
          target: viewerId,
          sender: peerIdRef.current
        }))
      }
    }

    // Логирование состояния соединения
    pc.onconnectionstatechange = () => {
      console.log(`[Стример] Состояние соединения с ${viewerId}:`, pc.connectionState)
    }

    const offer = await pc.createOffer()
    await pc.setLocalDescription(offer)

    console.log('🟢 Стример отправляет offer зрителю:', viewerId)
    ws.send(JSON.stringify({
      type: 'webrtc-offer',
      sdp: JSON.stringify(offer),
      target: viewerId,
      sender: peerIdRef.current
    }))
  }

  useEffect(() => {
    if (!ws) return

    const handleMessage = async (event: MessageEvent) => {
      try {
        const msg = JSON.parse(event.data)
        
        if (msg.type && msg.type.startsWith('webrtc-')) {
          // console.log('📩 Получено WebRTC сообщение:', msg.type) // Включи, если нужно
        } else {
          return
        }

        if (msg.sender === peerIdRef.current)
          return

        // --- СТРИМЕР ---
        if (localStreamRef.current) {
          if (msg.type === 'webrtc-request-offer') {
            console.log('🟢 Стример получил запрос offer, создаем...')
            const viewerId = msg.target || generateId()
            await createAndSendOffer(viewerId)
          }

          if (msg.type === 'webrtc-answer') {
            const viewerId = msg.target
            if (!viewerId) return
            const pc = peerConnections.current.get(viewerId)
            if (pc) {
              await pc.setRemoteDescription(new RTCSessionDescription(JSON.parse(msg.sdp)))
              setViewerCount(peerConnections.current.size)
              
              // Применяем отложенные ICE-кандидаты
              const queue = iceQueues.current.get(viewerId) || []
              for (const candidate of queue) {
                await pc.addIceCandidate(new RTCIceCandidate(candidate)).catch(console.error)
              }
              iceQueues.current.set(viewerId, [])
            }
          }

          if (msg.type === 'webrtc-ice') {
            const viewerId = msg.target
            const pc = peerConnections.current.get(viewerId)
            if (pc) {
              const candidate = JSON.parse(msg.sdp)
              if (pc.remoteDescription) {
                // Если описание уже есть - добавляем сразу
                await pc.addIceCandidate(new RTCIceCandidate(candidate)).catch(console.error)
              } else {
                // Если описания еще нет - кладем в очередь
                const queue = iceQueues.current.get(viewerId) || []
                queue.push(candidate)
                iceQueues.current.set(viewerId, queue)
              }
            }
          }
        } 
        // --- ЗРИТЕЛЬ ---
        else {
          if (msg.target && msg.target !== viewerIdRef.current) return

          if (msg.type === 'webrtc-offer') {
            console.log('🔵 Зритель получил offer, создаем answer...')
            const pc = new RTCPeerConnection(rtcConfig)
            peerConnections.current.set('viewer', pc)
            iceQueues.current.set('viewer', [])
            
            pc.ontrack = (e) => {
              console.log('🎥 Получен видеопоток!')
              if (remoteVideoRef.current) {
                remoteVideoRef.current.srcObject = e.streams[0]
              }
            }

            pc.onicecandidate = (e) => {
              if (e.candidate && ws.readyState === WebSocket.OPEN) {
                ws.send(JSON.stringify({
                  type: 'webrtc-ice',
                  sdp: JSON.stringify(e.candidate),
                  target: msg.target,
                  sender: peerIdRef.current
                }))
              }
            }

            pc.onconnectionstatechange = () => {
              console.log(`[Зритель] Состояние соединения:`, pc.connectionState)
            }

            await pc.setRemoteDescription(new RTCSessionDescription(JSON.parse(msg.sdp)))
            const answer = await pc.createAnswer()
            await pc.setLocalDescription(answer)
            
            ws.send(JSON.stringify({
              type: 'webrtc-answer',
              sdp: JSON.stringify(answer),
              target: msg.target,
              sender: peerIdRef.current 
            }))

            // Применяем отложенные ICE-кандидаты
            const queue = iceQueues.current.get('viewer') || []
            for (const candidate of queue) {
              await pc.addIceCandidate(new RTCIceCandidate(candidate)).catch(console.error)
            }
            iceQueues.current.set('viewer', [])
          }

          if (msg.type === 'webrtc-ice') {
            const pc = peerConnections.current.get('viewer')
            if (pc) {
              const candidate = JSON.parse(msg.sdp)
              if (pc.remoteDescription) {
                await pc.addIceCandidate(new RTCIceCandidate(candidate)).catch(console.error)
              } else {
                const queue = iceQueues.current.get('viewer') || []
                queue.push(candidate)
                iceQueues.current.set('viewer', queue)
              }
            }
          }
        }
      } catch (err) {
        console.error('Ошибка обработки сообщения:', err)
      }
    }

    ws.addEventListener('message', handleMessage)
    return () => ws.removeEventListener('message', handleMessage)
  }, [ws])

  const startStreaming = async () => {
    try {
      const stream = await navigator.mediaDevices.getDisplayMedia({ video: true })
      localStreamRef.current = stream
      setRole('streamer')
      
      if (localVideoRef.current) {
        localVideoRef.current.srcObject = stream
      }
    } catch (err) {
      console.error('Ошибка захвата экрана:', err)
    }
  }

  const startWatching = () => {
    setRole('viewer')
    console.log('🔵 Нажата кнопка Смотреть, отправляем запрос offer')
    ws?.send(JSON.stringify({ type: 'webrtc-request-offer', target: viewerIdRef.current, sender: peerIdRef.current }))
  }

  return (
    <div className="stream-container">
      {role === 'streamer' && (
        <video ref={localVideoRef} autoPlay muted playsInline className="video-box" />
      )}
      
      {role === 'viewer' && (
        <video ref={remoteVideoRef} autoPlay muted playsInline className="video-box" />
      )}

      {role === 'none' && (
        <div className="stream-controls">
          {canStream && (
          <button onClick={startStreaming}>Начать трансляцию (показать экран)</button>
          )}
          <button onClick={startWatching}>Смотреть</button>
        </div>
      )}

      {role === 'streamer' && <p>Зрителей: {viewerCount}</p>}
    </div>
  )
}