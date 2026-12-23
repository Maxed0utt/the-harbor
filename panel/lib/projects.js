'use strict'

/**
 * Turns the Docker Engine `GET /containers/json` list into projects for the
 * panel. Pure functions only, so they can be tested without Docker.
 *
 * Only names, images, state and published ports are read. Never pass
 * `Command`, `Labels` wholesale or anything from `inspect` to the page:
 * commands can carry passwords (e.g. `redis-server --requirepass ...`).
 */

const COMPOSE_PROJECT = 'com.docker.compose.project'
const COMPOSE_SERVICE = 'com.docker.compose.service'
const COMPOSE_DIR = 'com.docker.compose.project.working_dir'

/**
 * How each kind of container is shown. The first rule whose `image` regex
 * matches wins. `links` maps a container (private) port to a link label;
 * ports not listed there are shown as plain text with `portLabel`.
 */
const KINDS = [
  {kind: 'phpmyadmin', image: /phpmyadmin/i, title: 'phpMyAdmin', links: {80: 'phpMyAdmin'}},
  {kind: 'minio', image: /minio/i, title: 'MinIO', links: {9001: 'MinIO console'}, portLabel: 'S3 API'},
  {
    kind: 'proxy',
    image: /nginx-proxy-manager/i,
    title: 'Nginx Proxy Manager',
    links: {81: 'Proxy admin'},
    portLabel: 'traffic'
  },
  {kind: 'mariadb', image: /mariadb/i, title: 'MariaDB', links: {}, portLabel: 'MariaDB'},
  {kind: 'mysql', image: /(^|\/)mysql/i, title: 'MySQL', links: {}, portLabel: 'MySQL'},
  {kind: 'postgres', image: /postgres|pgvector/i, title: 'Postgres', links: {}, portLabel: 'Postgres'},
  {kind: 'redis', image: /redis/i, title: 'Redis', links: {}, portLabel: 'Redis'},
  {kind: 'mongo', image: /mongo/i, title: 'MongoDB', links: {}, portLabel: 'MongoDB'},
  {kind: 'autoheal', image: /autoheal/i, title: 'Autoheal', links: {}, portLabel: 'port'}
]

/** Fallback for anything unrecognised: assume every published port is a web app. */
const APP_KIND = {kind: 'app', title: 'App', links: null, portLabel: 'port'}

/** Sort order of kinds inside a project: things you click first. */
const KIND_ORDER = ['app', 'phpmyadmin', 'minio', 'proxy', 'mariadb', 'mysql', 'postgres', 'mongo', 'redis', 'autoheal']

/**
 * Pick the display rule for an image name.
 * @param {string} image Image reference, e.g. `mariadb:10.6`.
 * @returns {object} One entry of KINDS, or APP_KIND.
 */
function kindOf(image) {
  return KINDS.find(rule => rule.image.test(image || '')) || APP_KIND
}

/**
 * Published ports of a container, one entry per host port (Docker lists the
 * IPv4 and IPv6 bindings separately; they are merged).
 * @param {Array<{PrivatePort: number, PublicPort?: number, IP?: string, Type: string}>} ports
 * @returns {Array<{hostPort: number, containerPort: number, localOnly: boolean}>}
 */
function publishedPorts(ports) {
  const byHostPort = new Map()
  for (const port of ports || []) {
    if (!port.PublicPort || port.Type !== 'tcp') continue
    const existing = byHostPort.get(port.PublicPort)
    // A port is "local only" when every binding is on loopback (127.0.0.1 / ::1).
    const loopback = port.IP === '127.0.0.1' || port.IP === '::1'
    if (existing) existing.localOnly = existing.localOnly && loopback
    else byHostPort.set(port.PublicPort, {hostPort: port.PublicPort, containerPort: port.PrivatePort, localOnly: loopback})
  }
  return [...byHostPort.values()].sort((a, b) => a.hostPort - b.hostPort)
}

/**
 * Health in a form the page can show: `healthy`, `unhealthy`, `starting`,
 * `running` (no healthcheck defined) or the stopped state (`exited`, ...).
 * @param {{State: string, Status: string}} container
 * @returns {string}
 */
function healthOf(container) {
  if (container.State !== 'running') return container.State || 'unknown'
  const match = /\((healthy|unhealthy|health: starting)\)/.exec(container.Status || '')
  if (!match) return 'running'
  return match[1] === 'health: starting'
    ? 'starting'
    : match[1]
}

/**
 * Shape one container for the page.
 * @param {object} container One item of Docker's `/containers/json`.
 * @returns {object}
 */
function toService(container) {
  const labels = container.Labels || {}
  const rule = kindOf(container.Image)
  const name = (container.Names?.[0] || container.Id?.slice(0, 12) || 'unknown').replace(/^\//, '')
  const ports = publishedPorts(container.Ports).map(port => {
    const linkLabel = rule.links === null
      ? 'App'
      : rule.links[port.containerPort]
    return linkLabel
      ? {...port, link: true, label: linkLabel}
      : {...port, link: false, label: rule.portLabel}
  })
  return {
    name,
    service: labels[COMPOSE_SERVICE] || name,
    kind: rule.kind,
    title: rule.title,
    image: container.Image,
    health: healthOf(container),
    running: container.State === 'running',
    uptime: container.Status || '',
    ports
  }
}

/**
 * Group containers by Docker Compose project. Containers started without
 * Compose get a project of their own, named after the container.
 * @param {object[]} containers Docker's `/containers/json?all=1` response.
 * @returns {Array<{name: string, directory: string|null, services: object[], running: number, total: number}>}
 */
function groupProjects(containers) {
  const projects = new Map()
  for (const container of containers || []) {
    const labels = container.Labels || {}
    const service = toService(container)
    const projectName = labels[COMPOSE_PROJECT] || service.name
    if (!projects.has(projectName))
      projects.set(projectName, {name: projectName, directory: labels[COMPOSE_DIR] || null, services: []})
    projects.get(projectName).services.push(service)
  }
  return [...projects.values()]
    .map(project => {
      project.services.sort(
        (a, b) => KIND_ORDER.indexOf(a.kind) - KIND_ORDER.indexOf(b.kind) || a.name.localeCompare(b.name)
      )
      project.total = project.services.length
      project.running = project.services.filter(s => s.running).length
      return project
    })
    // Projects with something running first, then alphabetical.
    .sort((a, b) => Number(b.running > 0) - Number(a.running > 0) || a.name.localeCompare(b.name))
}

module.exports = {groupProjects, publishedPorts, healthOf, kindOf}
