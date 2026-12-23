'use strict'

const test = require('node:test')
const assert = require('node:assert/strict')
const {groupProjects, publishedPorts, healthOf} = require('../lib/projects')
const {renderPage, linkHost} = require('../lib/render')

/**
 * Build a container the way Docker's `/containers/json` returns it.
 * @param {object} overrides
 * @returns {object}
 */
function container(overrides) {
  return {
    Id: 'abc123def4567890',
    Names: ['/demo'],
    Image: 'demo:latest',
    Command: 'redis-server --requirepass hunter2',
    State: 'running',
    Status: 'Up 2 hours (healthy)',
    Ports: [],
    Labels: {},
    ...overrides
  }
}

const fixture = [
  container({
    Names: ['/shop-phpmyadmin'],
    Image: 'phpmyadmin',
    Status: 'Up 3 months',
    Ports: [
      {IP: '0.0.0.0', PrivatePort: 80, PublicPort: 8892, Type: 'tcp'},
      {IP: '::', PrivatePort: 80, PublicPort: 8892, Type: 'tcp'}
    ],
    Labels: {'com.docker.compose.project': 'shop', 'com.docker.compose.project.working_dir': '/home/pi/shop'}
  }),
  container({
    Names: ['/shop-mariadb'],
    Image: 'mariadb:10.6',
    Ports: [{IP: '127.0.0.1', PrivatePort: 3306, PublicPort: 3009, Type: 'tcp'}],
    Labels: {'com.docker.compose.project': 'shop'}
  }),
  container({
    Names: ['/shop-nodejs'],
    Image: 'shop-nodejs',
    Ports: [{IP: '0.0.0.0', PrivatePort: 4000, PublicPort: 4000, Type: 'tcp'}],
    Labels: {'com.docker.compose.project': 'shop'}
  }),
  container({
    Names: ['/shop-minio'],
    Image: 'minio/minio:latest',
    Ports: [
      {IP: '0.0.0.0', PrivatePort: 9000, PublicPort: 9002, Type: 'tcp'},
      {IP: '0.0.0.0', PrivatePort: 9001, PublicPort: 9003, Type: 'tcp'}
    ],
    Labels: {'com.docker.compose.project': 'shop'}
  }),
  container({Names: ['/old-tool'], State: 'exited', Status: 'Exited (0) 2 weeks ago', Image: 'tool:1'})
]

test('groups containers by compose project, stopped projects last', () => {
  const projects = groupProjects(fixture)
  assert.deepEqual(projects.map(p => p.name), ['shop', 'old-tool'])
  assert.equal(projects[0].directory, '/home/pi/shop')
  assert.equal(projects[0].running, 4)
  assert.equal(projects[1].running, 0)
})

test('orders services so the clickable ones come first', () => {
  const [shop] = groupProjects(fixture)
  assert.deepEqual(shop.services.map(s => s.kind), ['app', 'phpmyadmin', 'minio', 'mariadb'])
})

test('links phpMyAdmin, MinIO console and apps; databases stay text', () => {
  const [shop] = groupProjects(fixture)
  const byKind = Object.fromEntries(shop.services.map(s => [s.kind, s]))
  assert.deepEqual(byKind.phpmyadmin.ports, [
    {hostPort: 8892, containerPort: 80, localOnly: false, link: true, label: 'phpMyAdmin'}
  ])
  assert.deepEqual(byKind.minio.ports.map(p => [p.hostPort, p.link]), [[9002, false], [9003, true]])
  assert.equal(byKind.app.ports[0].link, true)
  assert.equal(byKind.mariadb.ports[0].link, false)
  assert.equal(byKind.mariadb.ports[0].localOnly, true)
})

test('merges IPv4 and IPv6 bindings of one host port', () => {
  const ports = publishedPorts([
    {IP: '127.0.0.1', PrivatePort: 80, PublicPort: 81, Type: 'tcp'},
    {IP: '::', PrivatePort: 80, PublicPort: 81, Type: 'tcp'},
    {IP: '0.0.0.0', PrivatePort: 53, PublicPort: 53, Type: 'udp'}
  ])
  assert.deepEqual(ports, [{hostPort: 81, containerPort: 80, localOnly: false}])
})

test('reads health from the status text', () => {
  assert.equal(healthOf({State: 'running', Status: 'Up 1 hour (healthy)'}), 'healthy')
  assert.equal(healthOf({State: 'running', Status: 'Up 5 seconds (health: starting)'}), 'starting')
  assert.equal(healthOf({State: 'running', Status: 'Up 3 months'}), 'running')
  assert.equal(healthOf({State: 'exited', Status: 'Exited (1)'}), 'exited')
})

test('never renders container commands (they can hold passwords)', () => {
  const html = renderPage({projects: groupProjects(fixture), host: 'pi.local', generatedAt: new Date(0)})
  assert.ok(!html.includes('hunter2'))
  assert.ok(html.includes('href="http://pi.local:8892/"'))
})

test('escapes names coming from Docker', () => {
  const html = renderPage({
    projects: groupProjects([container({Names: ['/<script>x</script>']})]),
    host: 'pi.local',
    generatedAt: new Date(0)
  })
  assert.ok(!html.includes('<script>x'))
})

test('builds links from a safe Host header only', () => {
  assert.equal(linkHost('192.168.1.10:8800', 'fallback'), '192.168.1.10')
  assert.equal(linkHost('[fe80::1]:8800', 'fallback'), '[fe80::1]')
  assert.equal(linkHost('evil.com"><script>', 'fallback'), 'fallback')
  assert.equal(linkHost(undefined, 'fallback'), 'fallback')
})

const {backupStatus} = require('../lib/backups')

test('summarises backup state for the panel', () => {
  const now = new Date('2026-12-10T12:00:00Z')
  assert.equal(backupStatus(undefined, now), null)
  assert.equal(backupStatus({ok: true, lastSuccess: '2026-12-10T08:30:00Z', files: [{}, {}]}, now).status, 'ok')
  assert.equal(backupStatus({ok: true, lastSuccess: '2026-12-08T08:30:00Z'}, now).status, 'stale')
  const failed = backupStatus({ok: false, lastSuccess: '', error: 'upload failed'}, now)
  assert.equal(failed.status, 'failed')
  assert.match(failed.detail, /never backed up/)
})

test('shows the backup badge on the matching project card', () => {
  const html = renderPage({
    projects: groupProjects(fixture),
    backups: {shop: {status: 'failed', label: 'Backup failed', detail: '<b>x</b>'}},
    host: 'pi.local',
    generatedAt: new Date(0)
  })
  assert.ok(html.includes('backup-failed'))
  assert.ok(!html.includes('<b>x</b>'))
})
