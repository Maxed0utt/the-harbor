'use strict'

const {describe, it} = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const {ROOT, run, tempDir} = require('./helpers')

/** An upstream repository at v1.0.0 and somebody's clone of it. */
async function setup(t) {
  const dir = tempDir(t)
  const up = path.join(dir, 'up')
  const mine = path.join(dir, 'mine')
  fs.mkdirSync(path.join(up, 'bin'), {recursive: true})
  for (const name of ['update', 'release']) fs.copyFileSync(path.join(ROOT, 'bin', name), path.join(up, 'bin', name))
  fs.copyFileSync(path.join(ROOT, 'CHANGELOG.md'), path.join(up, 'CHANGELOG.md'))

  const git = async (cwd, ...args) => {
    const result = await run(cwd, 'git', args)
    assert.equal(result.code, 0, `git ${args.join(' ')}\n${result.out}`)
    return result.out.trim()
  }
  const commit = async (cwd, message, files) => {
    for (const [name, text] of Object.entries(files)) {
      fs.mkdirSync(path.dirname(path.join(cwd, name)), {recursive: true})
      fs.writeFileSync(path.join(cwd, name), text)
    }
    await git(cwd, 'add', '-A')
    await git(cwd, 'commit', '-q', '-m', message)
    return git(cwd, 'rev-parse', 'HEAD')
  }
  const release = async version => {
    const result = await run(up, 'bin/release', [version])
    assert.equal(result.code, 0, result.out)
  }
  const update = (...args) => run(mine, 'bin/update', args, {HARBOR_UPSTREAM: up})

  await git(up, 'init', '-q', '-b', 'main')
  await commit(up, 'First', {'a.txt': 'one\n', 'b.txt': 'one\n'})
  fs.rmSync(path.join(up, 'CHANGELOG.md'))
  await git(up, 'checkout', '-q', '--', 'CHANGELOG.md')
  await git(up, 'tag', '-a', 'v1.0.0', '-m', 'v1.0.0')
  await git(dir, 'clone', '-q', up, mine)
  const read = name => fs.readFileSync(path.join(mine, name), 'utf8')
  const has = name => fs.existsSync(path.join(mine, name))
  return {up, mine, git, commit, release, update, read, has}
}

describe('bin/update', {concurrency: true}, () => {
  it('offers released changes only, and nothing on a fresh clone', async t => {
    const s = await setup(t)
    assert.match((await s.update()).out, /none/)
    await s.commit(s.up, 'Add: c', {'c.txt': 'c\n'})
    const before = await s.update()
    assert.doesNotMatch(before.out, /Add: c/)
    assert.match(before.out, /1 not released yet/)
    assert.match((await s.update('--main')).out, /unreleased\n.*Add: c/)
    await s.release('1.1.0')
    const after = await s.update()
    assert.match(after.out, /v1\.1\.0\n.*Add: c/)
    assert.doesNotMatch(after.out, /Release:/)
  })

  it('takes some changes, declines others and remembers both', async t => {
    const s = await setup(t)
    await s.commit(s.mine, 'My own edit', {'b.txt': 'mine\n'})
    const c = await s.commit(s.up, 'Add: c', {'c.txt': 'c\n'})
    const d = await s.commit(s.up, 'Add: d', {'d.txt': 'd\n'})
    await s.commit(s.up, 'Add: e', {'e.txt': 'e\n'})
    await s.release('1.1.0')

    const result = await s.update('apply', '--take', c.slice(0, 7), '--decline', d.slice(0, 7))
    assert.equal(result.code, 0, result.out)
    assert.equal(await s.git(s.mine, 'branch', '--show-current'), 'harbor-update/v1.1.0')
    assert.deepEqual([s.has('c.txt'), s.has('d.txt'), s.has('e.txt')], [true, false, false])
    assert.equal(s.read('b.txt'), 'mine\n')
    assert.equal(await s.git(s.mine, 'status', '--porcelain'), '')

    const next = await s.update()
    assert.match(next.out, /Add: e/)
    assert.doesNotMatch(next.out, /Add: [cd]/)
    assert.match((await s.update('--declined')).out, /Add: d/)

    // Changing your mind about a declined change.
    assert.equal((await s.update('apply', '--take', d)).code, 0)
    assert.ok(s.has('d.txt'))
    assert.match(s.read('.harbor-updates'), new RegExp(`taken ${d}`))
    assert.doesNotMatch(s.read('.harbor-updates'), /declined/)
  })

  it('leaves the original branch alone and "all" skips what is declined', async t => {
    const s = await setup(t)
    await s.commit(s.up, 'Add: c', {'c.txt': 'c\n'})
    const d = await s.commit(s.up, 'Add: d', {'d.txt': 'd\n'})
    await s.release('1.1.0')
    const main = await s.git(s.mine, 'rev-parse', 'main')
    assert.equal((await s.update('apply', '--take', 'all', '--decline', d)).code, 0)
    assert.deepEqual([s.has('c.txt'), s.has('d.txt')], [true, false])
    assert.equal(await s.git(s.mine, 'rev-parse', 'main'), main)
  })

  it('a dry run changes nothing and reports conflicts', async t => {
    const s = await setup(t)
    await s.commit(s.mine, 'My own edit', {'a.txt': 'mine\n'})
    const a = await s.commit(s.up, 'Update: a', {'a.txt': 'two\n'})
    await s.release('1.1.0')
    const head = await s.git(s.mine, 'rev-parse', 'HEAD')
    const result = await s.update('apply', '--take', a, '--dry-run')
    assert.equal(result.code, 2, result.out)
    assert.match(result.out, /CONFLICT.*Update: a\n\s+in: a\.txt/)
    assert.equal(await s.git(s.mine, 'rev-parse', 'HEAD'), head)
    assert.equal(await s.git(s.mine, 'branch', '--show-current'), 'main')
    assert.equal(await s.git(s.mine, 'worktree', 'list').then(o => o.split('\n').length), 1)
  })

  it('stops cleanly at a conflict and finishes after it is resolved', async t => {
    const s = await setup(t)
    await s.commit(s.mine, 'My own edit', {'a.txt': 'mine\n'})
    await s.commit(s.up, 'Add: c', {'c.txt': 'c\n'})
    const a = await s.commit(s.up, 'Update: a', {'a.txt': 'two\n'})
    await s.commit(s.up, 'Add: d', {'d.txt': 'd\n'})
    await s.release('1.1.0')

    assert.equal((await s.update('apply', '--take', 'all')).code, 2)
    assert.deepEqual([s.has('c.txt'), s.has('d.txt')], [true, false])
    assert.equal(await s.git(s.mine, 'status', '--porcelain'), '')

    assert.notEqual((await run(s.mine, 'git', ['cherry-pick', '-x', a])).code, 0)
    fs.writeFileSync(path.join(s.mine, 'a.txt'), 'mine and two\n')
    await s.git(s.mine, 'add', 'a.txt')
    await s.git(s.mine, '-c', 'core.editor=true', 'cherry-pick', '--continue')

    const rest = await s.update('apply', '--take', 'all')
    assert.equal(rest.code, 0, rest.out)
    assert.ok(s.has('d.txt'))
    assert.equal(s.read('a.txt'), 'mine and two\n')
    assert.match((await s.update()).out, /none/)
  })

  it('refuses a dirty tree and unknown ids', async t => {
    const s = await setup(t)
    await s.commit(s.up, 'Add: c', {'c.txt': 'c\n'})
    await s.release('1.1.0')
    assert.match((await s.update('apply', '--take', 'deadbeef')).out, /not one of the offered/)
    fs.writeFileSync(path.join(s.mine, 'a.txt'), 'dirty\n')
    const result = await s.update('apply', '--take', 'all')
    assert.equal(result.code, 1)
    assert.match(result.out, /uncommitted/)
  })

  it('after an ordinary git pull there is nothing left to decide', async t => {
    const s = await setup(t)
    await s.commit(s.up, 'Add: c', {'c.txt': 'c\n'})
    await s.release('1.1.0')
    await s.git(s.mine, 'pull', '-q')
    assert.match((await s.update()).out, /none/)
  })

  it('bin/release lists the changes, newest release first', async t => {
    const s = await setup(t)
    await s.commit(s.up, 'Add: c', {'c.txt': 'c\n'})
    await s.release('1.1.0')
    await s.commit(s.up, 'Fix: d', {'d.txt': 'd\n'})
    await s.release('1.1.1')
    const log = fs.readFileSync(path.join(s.up, 'CHANGELOG.md'), 'utf8')
    assert.match(log, /## v1\.1\.1[^]*- Fix: d[^]*## v1\.1\.0[^]*- Add: c/)
    assert.equal((await run(s.up, 'bin/release', ['1.0.5'])).code, 1)
  })
})
