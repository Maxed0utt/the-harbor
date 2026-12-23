'use strict'

const {execFile} = require('node:child_process')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')

const ROOT = path.join(__dirname, '..')

/**
 * Run a command without throwing on failure.
 * @returns {Promise<{code: number, out: string}>} Exit code, stdout and stderr together.
 */
function run(cwd, command, args = [], env = {}) {
  return new Promise(resolve => {
    execFile(command, args, {
      cwd,
      env: {
        ...process.env,
        GIT_CONFIG_GLOBAL: '/dev/null',
        GIT_AUTHOR_NAME: 't', GIT_AUTHOR_EMAIL: 't@example.com',
        GIT_COMMITTER_NAME: 't', GIT_COMMITTER_EMAIL: 't@example.com',
        ...env
      }
    }, (error, stdout, stderr) => resolve({code: error ? error.code : 0, out: stdout + stderr}))
  })
}

/** A temporary folder removed when the test ends. */
function tempDir(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'harbor-test-'))
  t.after(() => fs.rmSync(dir, {recursive: true, force: true}))
  return dir
}

module.exports = {ROOT, run, tempDir}
