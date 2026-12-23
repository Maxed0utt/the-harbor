'use strict'

/**
 * Server-side HTML for the panel. Everything coming from Docker is escaped.
 */

/**
 * Escape text for HTML content and attribute values.
 * @param {unknown} value
 * @returns {string}
 */
function escapeHtml(value) {
  return String(value ?? '').replace(/[&<>"']/g, char => ({
    '&': '&amp;',
    '<': '&lt;',
    '>': '&gt;',
    '"': '&quot;',
    "'": '&#39;'
  })[char])
}

/**
 * The hostname links should point at: whatever name or IP the browser used to
 * reach the panel, so links work from any machine on the network. Anything
 * that is not a plain hostname / IPv4 / bracketed IPv6 falls back to `fallback`.
 * @param {string|undefined} hostHeader The request's Host header.
 * @param {string} fallback
 * @returns {string}
 */
function linkHost(hostHeader, fallback) {
  const host = String(hostHeader || '')
  const bracketed = /^(\[[0-9a-fA-F:]+\])(:\d+)?$/.exec(host)
  if (bracketed) return bracketed[1]
  const plain = /^([A-Za-z0-9.-]+)(:\d+)?$/.exec(host)
  return plain
    ? plain[1]
    : fallback
}

/**
 * One port, as a link or as plain text.
 * @param {{hostPort: number, link: boolean, label: string, localOnly: boolean}} port
 * @param {string} host
 * @returns {string}
 */
function renderPort(port, host) {
  const local = port.localOnly
    ? ' <span class="note">(server only)</span>'
    : ''
  if (port.link && !port.localOnly)
    return `<a class="port-link" href="http://${host}:${port.hostPort}/" target="_blank" rel="noopener">${escapeHtml(port.label)} <span class="port">:${port.hostPort}</span></a>`
  return `<span class="port-text">${escapeHtml(port.label)} <span class="port">:${port.hostPort}</span>${local}</span>`
}

/**
 * One container row.
 * @param {object} service From projects.groupProjects.
 * @param {string} host
 * @returns {string}
 */
function renderService(service, host) {
  const ports = service.ports.length
    ? service.ports.map(port => renderPort(port, host)).join(' ')
    : '<span class="note">not published</span>'
  return `<li class="service${service.running ? '' : ' stopped'}">
    <span class="health health-${escapeHtml(service.health)}">${escapeHtml(service.health)}</span>
    <span class="service-name" title="${escapeHtml(service.image)}">${escapeHtml(service.title)} <small>${escapeHtml(service.name)}</small></span>
    <span class="ports">${ports}</span>
  </li>`
}

/**
 * Backup badge for a project card, or nothing if it is not backed up.
 * @param {{status: string, label: string, detail: string}|null|undefined} backup
 * @returns {string}
 */
function renderBackup(backup) {
  if (!backup) return ''
  return `<p class="backup backup-${escapeHtml(backup.status)}" title="${escapeHtml(backup.detail)}">${escapeHtml(backup.label)}<span class="backup-detail"> · ${escapeHtml(backup.detail)}</span></p>`
}

/**
 * One project card.
 * @param {object} project From projects.groupProjects.
 * @param {string} host
 * @param {object} [backup] From backups.backupStatus.
 * @returns {string}
 */
function renderProject(project, host, backup) {
  const directory = project.directory
    ? `<p class="directory">${escapeHtml(project.directory)}</p>`
    : ''
  return `<article class="project" id="${escapeHtml(project.name)}">
    <header>
      <h2>${escapeHtml(project.name)}</h2>
      <span class="count">${project.running}/${project.total} running</span>
    </header>
    ${directory}
    ${renderBackup(backup)}
    <ul>${project.services.map(service => renderService(service, host)).join('')}</ul>
  </article>`
}

/**
 * The whole page.
 * @param {{projects: object[], backups?: Record<string, object>, host: string, error?: string, generatedAt: Date, timeZone?: string}} data
 * @returns {string}
 */
function renderPage({projects, backups = {}, host, error, generatedAt, timeZone}) {
  const body = error
    ? `<p class="error" role="alert">Could not read Docker: ${escapeHtml(error)}</p>`
    : projects.map(project => renderProject(project, host, backups[project.name])).join('')
  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <meta http-equiv="refresh" content="30">
  <title>The Harbor</title>
  <link rel="stylesheet" href="/style.css">
</head>
<body>
  <header class="top">
    <h1>The Harbor</h1>
    <p>${projects.length} projects · refreshed ${escapeHtml(generatedAt.toLocaleTimeString('en-CA', {timeZone}))}</p>
  </header>
  <main>${body}</main>
</body>
</html>`
}

module.exports = {renderPage, linkHost, escapeHtml}
