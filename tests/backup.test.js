'use strict'

const {describe, it} = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const {ROOT, run, tempDir} = require('./helpers')

const DOCKER = `#!/bin/bash
case "$*" in
  exec*) echo "select 1;"; [ -n "$BROKEN" ] || echo "-- Dump completed" ;;
  *" age -r "*) cat ;;
  *"rclone copyto"*) echo "upload \${@: -1}" >> "$LOG"; cat "$APP"/staging/*.age | wc -c > "$LOG.size" ;;
  *"rclone lsjson"*) echo "[{\\"Size\\":$(cat "$LOG.size")}]" ;;
esac
`
const CURL = '#!/bin/bash\necho "discord $*" >> "$LOG"\n'

const ENV = {R2_ACCESS_KEY_ID: 'x', R2_SECRET_ACCESS_KEY: 'x', R2_ENDPOINT: 'x', R2_BUCKET: 'bucket', DISCORD_WEBHOOK_URL: 'http://discord.invalid', SERVER_NAME: '"My Box"'}

/** A copy of the scripts with docker and curl replaced by stand-ins. */
function setup(t, {env = {}, conf = 'shop mariadb shop-db\n', key = 'age1abc\n'} = {}) {
  const dir = tempDir(t)
  const app = path.join(dir, 'app')
  const stubs = path.join(dir, 'stubs')
  for (const name of ['bin', 'config', 'systemd']) fs.cpSync(path.join(ROOT, name), path.join(app, name), {recursive: true})
  fs.mkdirSync(stubs)
  fs.writeFileSync(path.join(stubs, 'docker'), DOCKER, {mode: 0o755})
  fs.writeFileSync(path.join(stubs, 'curl'), CURL, {mode: 0o755})
  fs.writeFileSync(path.join(app, '.env'), Object.entries({...ENV, ...env}).map(([k, v]) => `${k}=${v}\n`).join(''))
  for (const [name, text] of [['backups.conf', conf], ['backup-recipient.txt', key]]) {
    fs.rmSync(path.join(app, 'config', name), {force: true})
    if (text !== null) fs.writeFileSync(path.join(app, 'config', name), text)
  }
  const log = path.join(dir, 'log')
  fs.writeFileSync(log, '')
  return {
    app,
    log: () => fs.readFileSync(log, 'utf8'),
    run: (script, args, extra) => run(app, `bin/${script}`, args, {APP: app, LOG: log, PATH: `${stubs}:${process.env.PATH}`, ...extra})
  }
}

describe('bin/backup', {concurrency: true}, () => {
  it('uploads under the project name and writes state for the panel', async t => {
    const s = setup(t)
    const result = await s.run('backup')
    assert.equal(result.code, 0, result.out)
    assert.match(s.log(), /upload r2:bucket\/shop\/\d{4}\/\d\d\/\d\d\/shop-mariadb-shop-db-.*-manual\.sql\.gz\.age/)
    assert.equal(JSON.parse(fs.readFileSync(path.join(s.app, 'state', 'shop.json'))).ok, true)
    assert.deepEqual(fs.readdirSync(path.join(s.app, 'staging')), [])
  })

  it('puts BACKUP_PREFIX in front', async t => {
    const s = setup(t, {env: {BACKUP_PREFIX: 'box1/'}})
    assert.equal((await s.run('backup')).code, 0)
    assert.match(s.log(), /upload r2:bucket\/box1\/shop\//)
  })

  it('fails, alerts and uploads nothing when a dump is cut short', async t => {
    const s = setup(t)
    assert.equal((await s.run('backup', [], {BROKEN: '1'})).code, 1)
    assert.doesNotMatch(s.log(), /upload/)
    assert.match(s.log(), /FAILED.*My Box/)
  })

  for (const [name, options, message] of [
    ['no backups.conf', {conf: null}, /missing config\/backups\.conf/],
    ['an empty backups.conf', {conf: '# nothing\n'}, /lists nothing to back up/],
    ['no public key', {key: null}, /missing config\/backup-recipient\.txt/],
    ['the placeholder key', {key: 'age1replace-this\n'}, /does not hold an age public key/],
    ['a missing R2 setting', {env: {R2_BUCKET: ''}}, /R2_BUCKET is not set/]
  ]) {
    it(`explains and alerts on ${name}`, async t => {
      const s = setup(t, options)
      const result = await s.run('backup')
      assert.equal(result.code, 2)
      assert.match(result.out, message)
      assert.match(s.log(), /discord.*Setup problem/)
    })
  }

  it('install-timer fills in this folder, time and zone', async t => {
    const s = setup(t, {env: {BACKUP_TIME: '04:15', TZ: 'Europe/Paris'}})
    const {code, out} = await s.run('install-timer', ['--print'])
    assert.equal(code, 0, out)
    assert.ok(out.includes(`ExecStart="${s.app}/bin/backup" --reason nightly`))
    assert.ok(out.includes('OnCalendar=*-*-* 04:15:00 Europe/Paris'))
    assert.doesNotMatch(out, /@[A-Z]+@/)
  })
})
