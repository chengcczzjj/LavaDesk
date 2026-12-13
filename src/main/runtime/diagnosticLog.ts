import { app } from 'electron'
import { promises as fs } from 'fs'
import { join } from 'path'

const MAX_LOG_BYTES = 2 * 1024 * 1024
const writeQueues = new Map<string, Promise<void>>()
let logsDirEnsured = false

/**
 * High-frequency pointer/hover events fire on every mouse click or cursor cross
 * across the desktop. Writing them to disk in normal runs caused continuous I/O.
 * Set LAVADESK_DIAGNOSTICS=1 to persist full verbose trace events.
 */
const VERBOSE_DOCK_EVENTS = new Set([
  'canvas.native-left-button',
  'canvas.cursor-region-changed',
  'canvas.mouse-passthrough-changed',
  'canvas.native-icon-click-decision',
  'renderer.canvas-hit-test',
  'renderer.dock-icon-pointer-down',
  'renderer.dock-launch-dispatched',
  'renderer.dock-launch-result',
  'renderer.dock-launch-suppressed',
])

function isVerboseDiagnosticsEnabled(): boolean {
  return process.env.LAVADESK_DIAGNOSTICS === '1'
}

export function getDockDiagnosticLogPath(): string {
  return join(app.getPath('userData'), 'logs', 'dock-diagnostics.jsonl')
}

export function getUpdateDiagnosticLogPath(): string {
  return join(app.getPath('userData'), 'logs', 'update-diagnostics.jsonl')
}

export function getDisplayDiagnosticLogPath(): string {
  return join(app.getPath('userData'), 'logs', 'display-diagnostics.jsonl')
}

function logDiagnostic(logPath: string, consoleScope: string, event: string, details: Record<string, unknown>): void {
  if (consoleScope === 'dock' && VERBOSE_DOCK_EVENTS.has(event) && !isVerboseDiagnosticsEnabled()) {
    return
  }

  const entry = {
    at: new Date().toISOString(),
    pid: process.pid,
    event,
    ...details,
  }
  const line = `${JSON.stringify(entry)}\n`
  if (isVerboseDiagnosticsEnabled() || consoleScope !== 'dock') {
    console.log(`[${consoleScope}-diagnostic] ${event}`, details)
  }

  const writeQueue = writeQueues.get(logPath) ?? Promise.resolve()
  writeQueues.set(logPath, writeQueue
    .then(async () => {
      if (!logsDirEnsured) {
        await fs.mkdir(join(app.getPath('userData'), 'logs'), { recursive: true })
        logsDirEnsured = true
      }
      try {
        const stat = await fs.stat(logPath)
        if (stat.size >= MAX_LOG_BYTES) {
          const previousPath = `${logPath}.1`
          await fs.rm(previousPath, { force: true })
          await fs.rename(logPath, previousPath)
        }
      } catch {
        // The log is created by appendFile on first use.
      }
      await fs.appendFile(logPath, line, 'utf8')
    })
    .catch((error) => {
      logsDirEnsured = false
      console.warn(`[${consoleScope}-diagnostic] failed to persist log:`, error)
    }))
}

export function logDockDiagnostic(event: string, details: Record<string, unknown> = {}): void {
  logDiagnostic(getDockDiagnosticLogPath(), 'dock', event, details)
}

export function logUpdateDiagnostic(event: string, details: Record<string, unknown> = {}): void {
  logDiagnostic(getUpdateDiagnosticLogPath(), 'update', event, details)
}

export function logDisplayDiagnostic(event: string, details: Record<string, unknown> = {}): void {
  logDiagnostic(getDisplayDiagnosticLogPath(), 'display', event, details)
}
