'use strict'

/**
 * The Harbor panel: one page listing every Docker Compose project on the server,
 * its containers, health and published ports, with click-through links to
 * phpMyAdmin, MinIO and the apps themselves.
 *
 * Reads Docker through docker-socket-proxy (containers listing only), never
 * the raw socket, so a bug here cannot start, stop or exec anything.
 */

const http = require('node:http')
const fs = require('node:fs')
const path = require('node:path')
const {groupProjects} = require('./lib/projects')
const {renderPage, linkHost} = require('./lib/render')
const {backupStatus} = require('./lib/backups')

const PORT = Number(process.env.PORT || 8800)
const DOCKER_URL = process.env.DOCKER_URL || 'http://socket-proxy:2375'
const FALLBACK_HOST = process.env.LINK_HOST || 'localhost'
const TIME_ZONE = process.env.TZ || 'UTC'
const STATE_DIR = process.env.STATE_DIR || '/state'
const STYLESHEET = fs.readFileSync(path.join(__dirname, 'public', 'style.css'))

/**
 * Fetch every container (running or not) from the Docker Engine API.
 * @returns {Promise<object[]>}
 */
async function listContainers() {
  const response = await fetch(`${DOCKER_URL}/containers/json?all=1`, {signal: AbortSignal.timeout(5000)})
  if (!response.ok) throw new Error(`Docker API answered ${response.status}`)
  return response.json()
}

/**
 * Backup status per project from the state files bin/backup writes. A missing
 * or unreadable state folder just means no backup badges.
 * @param {Date} now
 * @returns {Promise<Record<string, object>>}
 */
async function readBackups(now) {
  const backups = {}
  let names = []
  try {
    names = await fs.promises.readdir(STATE_DIR)
  } catch {
    return backups
  }
  for (const name of names.filter(n => n.endsWith('.json'))) {
    try {
      const state = JSON.parse(await fs.promises.readFile(path.join(STATE_DIR, name), 'utf8'))
      backups[state.project || name.slice(0, -5)] = backupStatus(state, now)
    } catch (error) {
      console.error(`Unreadable backup state ${name}:`, error.message)
    }
  }
  return backups
}

/**
 * Send a response with security headers shared by every route.
 * @param {http.ServerResponse} res
 * @param {number} status
 * @param {string} type Content-Type.
 * @param {string|Buffer} body
 */
function send(res, status, type, body) {
  res.writeHead(status, {
    'Content-Type': type,
    'Cache-Control': 'no-store',
    'X-Content-Type-Options': 'nosniff',
    'Referrer-Policy': 'no-referrer',
    'Content-Security-Policy': "default-src 'none'; style-src 'self'; base-uri 'none'; form-action 'none'"
  })
  res.end(body)
}

/**
 * Route a request.
 * @param {http.IncomingMessage} req
 * @param {http.ServerResponse} res
 */
async function handle(req, res) {
  const {pathname} = new URL(req.url, 'http://panel')
  if (req.method !== 'GET' && req.method !== 'HEAD') return send(res, 405, 'text/plain', 'Method not allowed')
  if (pathname === '/health') return send(res, 200, 'text/plain', 'ok')
  if (pathname === '/style.css') return send(res, 200, 'text/css; charset=utf-8', STYLESHEET)
  if (pathname !== '/') return send(res, 404, 'text/plain', 'Not found')

  const host = linkHost(req.headers.host, FALLBACK_HOST)
  try {
    const now = new Date()
    const [containers, backups] = await Promise.all([listContainers(), readBackups(now)])
    const projects = groupProjects(containers)
    send(res, 200, 'text/html; charset=utf-8', renderPage({projects, backups, host, generatedAt: now, timeZone: TIME_ZONE}))
  } catch (error) {
    console.error('Reading Docker failed:', error)
    send(res, 502, 'text/html; charset=utf-8', renderPage({projects: [], host, error: error.message, generatedAt: new Date(), timeZone: TIME_ZONE}))
  }
}

const server = http.createServer((req, res) => {
  handle(req, res).catch(error => {
    console.error('Request failed:', error)
    if (!res.headersSent) send(res, 500, 'text/plain', 'Internal error')
  })
})

server.listen(PORT, () => console.log(`The Harbor panel listening on :${PORT}`))

// Docker stops containers with SIGTERM; close cleanly instead of waiting for SIGKILL.
process.on('SIGTERM', () => server.close(() => process.exit(0)))
