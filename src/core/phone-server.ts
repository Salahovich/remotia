import { createHash, timingSafeEqual } from 'node:crypto'
import { createServer, type IncomingMessage, type Server, type ServerResponse } from 'node:http'
import { type AddressInfo, createServer as createNetServer, type Server as NetServer, type Socket } from 'node:net'
import { TLSSocket } from 'node:tls'
import { type WebSocket, WebSocketServer } from 'ws'
import script from '../phone/app.js?raw'
import guide from '../phone/certificate.html?raw'
import guideScript from '../phone/certificate.js?raw'
import page from '../phone/index.html?raw'
import style from '../phone/style.css?raw'
import voice from '../phone/voice.js?raw'
import type { ComputerMessage, PhoneMessage, Transport } from '../shared/types'
import type { PhoneCertificates } from './certificates'

const HELLO_TIMEOUT_MS = 5000
const PING_MS = 3000
const MAX_MESSAGE_BYTES = 4 << 20

const GUIDE: Record<string, [type: string, body: string]> = {
  '/certificate': ['text/html; charset=utf-8', guide],
  '/certificate.js': ['text/javascript; charset=utf-8', guideScript],
  '/style.css': ['text/css; charset=utf-8', style],
}
const PAGE: Record<string, [type: string, body: string]> = {
  ...GUIDE,
  '/': ['text/html; charset=utf-8', page],
  '/app.js': ['text/javascript; charset=utf-8', script],
  '/voice.js': ['text/javascript; charset=utf-8', voice],
}

export interface PhoneHost {
  computerName(): string
  joined(name: string, transport: Transport): void
  /** `expected` when someone chose this, rather than the connection being lost. */
  left(expected: boolean): void
  message(message: PhoneMessage): void
  packet(data: Buffer): void
}

/**
 * Serves the page a phone opens, and carries what it sends.
 *
 * Browsers only allow the microphone and camera on HTTPS or on localhost, so there are three
 * doors: HTTPS for Wi-Fi, a loopback port that adb forwards for USB, and plain
 * HTTP that offers nothing but the certificate. The key is never accepted there.
 */
export class PhoneServer {
  private readonly sockets = new Set<Socket>()
  private readonly webSockets = new WebSocketServer({ noServer: true, maxPayload: MAX_MESSAGE_BYTES })
  private readonly servers: (Server | NetServer)[] = []
  private phone?: WebSocket

  constructor(
    private readonly certificates: PhoneCertificates,
    private key: string,
    private readonly host: PhoneHost,
  ) {}

  /** Returns the ports in use, which differ from the wanted ones when those are taken. */
  async start(wanted: { plain: number; encrypted: number; usb: number }) {
    const plain = createServer((req, res) => this.handle(req, res, GUIDE))
    const app = createServer((req, res) => this.handle(req, res, PAGE))
    app.on('upgrade', (req, socket, head) => {
      if (req.url !== '/phone') return socket.destroy()
      this.webSockets.handleUpgrade(req, socket, head, (ws) => this.greet(ws))
    })
    const encrypted = createNetServer((socket) => this.encrypt(socket, app))
    this.servers.push(plain, app, encrypted)
    return {
      plain: await listen(plain, wanted.plain),
      encrypted: await listen(encrypted, wanted.encrypted),
      usb: await listen(app, wanted.usb, '127.0.0.1'),
    }
  }

  stop(): void {
    this.phone?.terminate()
    for (const server of this.servers) {
      server.close()
      if ('closeAllConnections' in server) server.closeAllConnections()
    }
    this.sockets.forEach((socket) => socket.destroy())
  }

  send(message: ComputerMessage): void {
    this.phone?.send(JSON.stringify(message))
  }

  /** Lets the phone go. With a reason it stays away, without one it connects again. */
  disconnect(reason?: 'closed' | 'replaced' | 'refused'): void {
    if (!this.phone) return
    if (reason) this.send({ type: reason })
    const { phone } = this
    this.phone = undefined
    phone.close()
    this.host.left(reason !== undefined)
  }

  setKey(key: string): void {
    this.key = key
    this.disconnect('refused')
  }

  /** Picks the certificate of the network a phone came in on, then hands over to HTTP. */
  private encrypt(socket: Socket, server: Server): void {
    this.sockets.add(socket)
    socket.once('close', () => this.sockets.delete(socket))
    socket.on('error', () => socket.destroy())
    socket.setNoDelay(true)
    const secureContext = this.certificates.contextFor(plainAddress(socket.localAddress))
    if (!secureContext) return void socket.destroy()
    const secured = new TLSSocket(socket, { isServer: true, secureContext, ALPNProtocols: ['http/1.1'] })
    const giveUp = setTimeout(() => socket.destroy(), 10_000)
    secured.on('error', () => socket.destroy())
    secured.once('close', () => clearTimeout(giveUp))
    secured.once('secure', () => {
      clearTimeout(giveUp)
      server.emit('connection', secured)
    })
  }

  private handle(req: IncomingMessage, res: ServerResponse, files: typeof PAGE): void {
    res.setHeader('x-content-type-options', 'nosniff')
    res.setHeader('referrer-policy', 'no-referrer')
    res.setHeader('cache-control', 'no-store')
    const { pathname } = new URL(req.url ?? '/', 'http://phone')
    const file = files[pathname]
    if (req.method !== 'GET') return void res.writeHead(405).end()
    if (file) {
      res.setHeader('content-security-policy', "default-src 'self'; frame-ancestors 'none'; base-uri 'none'")
      return void res.writeHead(200, { 'content-type': file[0] }).end(file[1])
    }
    const authority = this.certificates.authorityFor(plainAddress(req.socket.localAddress))
    if (authority && pathname === '/certificate.json') {
      const { network, expiresAt } = authority
      return void res.writeHead(200, { 'content-type': 'application/json' }).end(JSON.stringify({ network, expiresAt }))
    }
    if (authority && pathname === '/remotia.crt') {
      const headers = {
        'content-type': 'application/x-x509-ca-cert',
        'content-disposition': 'attachment; filename="remotia.crt"',
      }
      return void res.writeHead(200, headers).end(authority.der)
    }
    res.writeHead(404).end()
  }

  /** A phone has to show the key before anything it sends is looked at. */
  private greet(ws: WebSocket): void {
    const giveUp = setTimeout(() => ws.terminate(), HELLO_TIMEOUT_MS)
    ws.on('error', () => ws.terminate())
    ws.once('close', () => clearTimeout(giveUp))
    ws.once('message', (data, isBinary) => {
      clearTimeout(giveUp)
      const hello = isBinary ? undefined : parse(String(data))
      if (hello?.type !== 'hello' || !sameKey(hello.key, this.key)) {
        ws.send(JSON.stringify({ type: 'refused' } satisfies ComputerMessage))
        return ws.close()
      }
      this.accept(ws, cleanName(hello.name), hello.transport === 'stream' ? 'stream' : 'webrtc')
    })
  }

  private accept(ws: WebSocket, name: string, transport: Transport): void {
    this.disconnect('replaced')
    this.phone = ws
    this.send({ type: 'ready', computer: this.host.computerName() })
    this.host.joined(name, transport)

    // Notices a phone that left the network without saying so.
    let answered = true
    const ping = setInterval(() => {
      if (!answered) return ws.terminate()
      answered = false
      ws.ping()
    }, PING_MS)
    ws.on('pong', () => (answered = true))
    ws.on('message', (data, isBinary) => {
      if (this.phone !== ws) return
      answered = true
      if (isBinary) return this.host.packet(data as Buffer)
      const message = parse(String(data))
      if (message) this.host.message(message)
    })
    ws.once('close', () => {
      clearInterval(ping)
      if (this.phone !== ws) return
      this.phone = undefined
      this.host.left(false)
    })
  }
}

const parse = (text: string): PhoneMessage | undefined => {
  try {
    const message = JSON.parse(text)
    return typeof message?.type === 'string' ? message : undefined
  } catch {
    return undefined
  }
}

const digest = (value: unknown) => createHash('sha256').update(String(value)).digest()
const sameKey = (given: unknown, key: string) => timingSafeEqual(digest(given), digest(key))

const cleanName = (name: unknown): string =>
  String(name ?? '')
    .replace(/[\p{Cc}\p{Cf}]/gu, '')
    .trim()
    .slice(0, 40) || 'Phone'

/** IPv4 clients show up as "::ffff:192.168.1.5" on a socket that also takes IPv6. */
const plainAddress = (address: string | undefined): string => address?.replace(/^::ffff:/, '') ?? ''

async function listen(server: Server | NetServer, port: number, host?: string): Promise<number> {
  try {
    await new Promise<void>((resolve, reject) => {
      server.once('error', reject)
      server.listen({ port, host }, () => {
        server.off('error', reject)
        resolve()
      })
    })
  } catch (error) {
    if (port !== 0 && (error as NodeJS.ErrnoException).code === 'EADDRINUSE') return listen(server, 0, host)
    throw error
  }
  server.on('error', (error) => console.warn('Phone server error', error))
  return (server.address() as AddressInfo).port
}
