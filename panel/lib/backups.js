'use strict'

/**
 * Backup status per project, from the state/<project>.json files bin/backup
 * writes. Pure functions; the server does the file reading.
 */

/** A nightly backup older than this is shown as stale. */
const STALE_AFTER_MS = 36 * 60 * 60 * 1000

/**
 * Human "x ago" for a duration.
 * @param {number} ms
 * @returns {string}
 */
function ago(ms) {
  const minutes = Math.round(ms / 60000)
  if (minutes < 60) return `${Math.max(minutes, 1)} min ago`
  const hours = Math.round(minutes / 60)
  if (hours < 48) return `${hours} h ago`
  return `${Math.round(hours / 24)} days ago`
}

/**
 * Summarise one project's backup state for display.
 * @param {{ok: boolean, lastSuccess?: string, error?: string}|undefined} state
 * @param {Date} now
 * @returns {{status: 'ok'|'stale'|'failed', label: string, detail: string}|null} null when the project is not backed up.
 */
function backupStatus(state, now) {
  if (!state) return null
  const lastSuccess = state.lastSuccess
    ? new Date(state.lastSuccess)
    : null
  const since = lastSuccess
    ? `last good backup ${ago(now - lastSuccess)}`
    : 'never backed up'
  if (!state.ok) return {status: 'failed', label: 'Backup failed', detail: `${state.error || 'unknown error'} (${since})`}
  if (now - lastSuccess > STALE_AFTER_MS) return {status: 'stale', label: `Backed up ${ago(now - lastSuccess)}`, detail: 'Older than 36 hours: is the nightly timer running?'}
  return {status: 'ok', label: `Backed up ${ago(now - lastSuccess)}`, detail: `${(state.files || []).length} file(s) in R2`}
}

module.exports = {backupStatus, STALE_AFTER_MS}
