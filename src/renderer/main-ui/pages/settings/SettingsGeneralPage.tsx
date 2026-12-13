import { useEffect, useState } from 'react'
import {
  Loader2,
  Power,
  Monitor,
  Sparkles,
  RefreshCw,
  Download,
  RotateCcw,
} from 'lucide-react'
import type { AppUpdateStatus, GlassMaterial } from '@shared/types'
import './settings.css'

function formatUpdateCheckTime(timestamp?: number): string {
  if (!timestamp) return '尚未完成检查'
  return `上次检查：${new Intl.DateTimeFormat('zh-CN', {
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
  }).format(timestamp)}`
}

export function SettingsGeneralPage() {
  const [autoStart, setAutoStart] = useState(false)
  const [autoStartBusy, setAutoStartBusy] = useState(false)
  const [autoStartMessage, setAutoStartMessage] = useState('')
  const [glassMaterial, setGlassMaterial] = useState<GlassMaterial>('frosted')
  const [glassBusy, setGlassBusy] = useState(false)
  const [updateStatus, setUpdateStatus] = useState<AppUpdateStatus | null>(null)
  const [updateActionBusy, setUpdateActionBusy] = useState(false)
  const [updateActionError, setUpdateActionError] = useState('')

  useEffect(() => {
    let alive = true
    void window.lingyue.app.getLaunchAtLogin().then((status) => {
      if (!alive) return
      setAutoStart(status.enabled)
      if (!status.supported && status.message) setAutoStartMessage(status.message)
    }).catch(() => undefined)

    void window.lingyue.widget.getGlassMaterial().then((material) => {
      if (alive) setGlassMaterial(material)
    }).catch(() => undefined)

    const offGlass = window.lingyue.widget.onGlassMaterialChanged((material) => {
      if (alive) setGlassMaterial(material)
    })

    void window.lingyue.app.getUpdateStatus().then((status) => {
      if (alive) setUpdateStatus(status)
    }).catch((error: unknown) => {
      if (alive) setUpdateActionError(error instanceof Error ? error.message : '读取更新状态失败')
    })

    const offUpdate = window.lingyue.app.onUpdateStateChanged((status) => {
      if (!alive) return
      setUpdateStatus(status)
      if (status.phase !== 'error') setUpdateActionError('')
    })

    return () => {
      alive = false
      offGlass()
      offUpdate()
    }
  }, [])

  const handleAutoStartToggle = async (enabled: boolean) => {
    if (autoStartBusy) return
    setAutoStartBusy(true)
    setAutoStartMessage('')
    try {
      const result = await window.lingyue.app.setLaunchAtLogin(enabled)
      setAutoStart(result.enabled)
      setAutoStartMessage(result.message || (result.enabled ? '已启用开机自启动' : '已关闭开机自启动'))
    } catch (error) {
      setAutoStartMessage((error as Error).message || '开机启动设置失败')
    } finally {
      setAutoStartBusy(false)
    }
  }

  const handleGlassMaterialChange = async (material: GlassMaterial) => {
    if (glassBusy || material === glassMaterial) return
    setGlassBusy(true)
    try {
      const next = await window.lingyue.widget.setGlassMaterial(material)
      setGlassMaterial(next)
    } finally {
      setGlassBusy(false)
    }
  }

  const handleUpdateAction = async () => {
    if (!updateStatus || updateActionBusy) return
    if (['checking', 'downloading', 'installing'].includes(updateStatus.phase)) return

    setUpdateActionBusy(true)
    setUpdateActionError('')
    try {
      if (updateStatus.phase === 'downloaded') {
        const started = await window.lingyue.app.installUpdate()
        if (!started) setUpdateActionError('更新安装器尚未准备好，请重新检查更新。')
        return
      }

      const shouldDownload = updateStatus.phase === 'available' || (
        updateStatus.phase === 'error' && Boolean(updateStatus.availableVersion)
      )
      const nextStatus = shouldDownload
        ? await window.lingyue.app.downloadUpdate()
        : await window.lingyue.app.checkForUpdates()
      setUpdateStatus(nextStatus)
    } catch (error) {
      setUpdateActionError((error as Error).message || '更新操作失败，请稍后重试。')
    } finally {
      setUpdateActionBusy(false)
    }
  }

  const updateWorking = updateActionBusy || Boolean(
    updateStatus && ['checking', 'downloading', 'installing'].includes(updateStatus.phase)
  )
  const updateActionLabel = !updateStatus
    ? '读取中'
    : updateStatus.phase === 'unsupported'
      ? '仅正式版可用'
      : updateStatus.phase === 'checking'
        ? '检查中'
        : updateStatus.phase === 'downloading'
          ? `下载中 ${Math.round(updateStatus.progressPercent || 0)}%`
          : updateStatus.phase === 'installing'
            ? '正在安装'
            : updateStatus.phase === 'downloaded'
              ? '重启并安装'
              : updateStatus.phase === 'available' || (updateStatus.phase === 'error' && updateStatus.availableVersion)
                ? `下载 v${updateStatus.availableVersion}`
                : '检查更新'
  const UpdateActionIcon = updateWorking
    ? Loader2
    : updateStatus?.phase === 'downloaded'
      ? RotateCcw
      : updateStatus?.phase === 'available'
        ? Download
        : RefreshCw

  return (
    <div className="settings-scroll">
      {/* ════════ 版本与更新 ════════ */}
      <div className="settings-group">
        <div className="settings-group__header">版本与更新</div>
        <div className="settings-card settings-update-card">
          <div className="settings-card__icon"><RefreshCw size={18} /></div>
          <div className="settings-card__body" aria-live="polite">
            <div className="settings-card__title">
              LavaDesk v{updateStatus?.currentVersion || '—'}
            </div>
            <div className="settings-card__desc settings-update-card__message">
              {updateActionError || updateStatus?.message || '正在读取更新状态…'}
            </div>
            <div className="settings-update-card__meta">
              {formatUpdateCheckTime(updateStatus?.lastCheckedAt)}
            </div>
            {updateStatus?.phase === 'downloading' && (
              <div className="settings-update-card__progress" aria-hidden="true">
                <span style={{ width: `${Math.max(0, Math.min(100, updateStatus.progressPercent || 0))}%` }} />
              </div>
            )}
          </div>
          <div className="settings-card__action">
            <button
              type="button"
              className="settings-btn settings-btn--primary settings-update-card__button"
              disabled={!updateStatus || updateStatus.phase === 'unsupported' || updateWorking}
              onClick={handleUpdateAction}
            >
              <UpdateActionIcon size={14} className={updateWorking ? 'spin' : undefined} />
              {updateActionLabel}
            </button>
          </div>
        </div>
      </div>

      {/* ════════ 外观与行为 ════════ */}
      <div className="settings-group">
        <div className="settings-group__header">外观与行为</div>

        {/* 桌面组件玻璃材质 */}
        <div className="settings-card">
          <div className="settings-card__icon"><Sparkles size={18} /></div>
          <div className="settings-card__body">
            <div className="settings-card__title">桌面组件默认玻璃材质</div>
            <div className="settings-card__desc">
              在动态壁纸上切换组件的光学玻璃质感：液态玻璃具备曲面透镜边缘折射与高光焦散，经典毛玻璃呈现柔和雾面模糊（Dock 与图标收纳也可在桌面编辑工具栏中单独覆盖）
            </div>
          </div>
          <div className="settings-card__action">
            <select
              className="settings-select"
              value={glassMaterial}
              disabled={glassBusy}
              aria-label="桌面组件默认玻璃材质"
              onChange={(e) => void handleGlassMaterialChange(e.target.value === 'liquid' ? 'liquid' : 'frosted')}
            >
              <option value="frosted">经典毛玻璃</option>
              <option value="liquid">液态玻璃（折射高光）</option>
            </select>
          </div>
        </div>

        {/* 开机自启动 */}
        <div className="settings-card">
          <div className="settings-card__icon"><Power size={18} /></div>
          <div className="settings-card__body">
            <div className="settings-card__title">开机自启动</div>
            <div className="settings-card__desc">系统启动时自动运行 LavaDesk 并恢复桌面壁纸与小组件</div>
            {autoStartMessage && <div className="settings-card__desc settings-card__desc--status">{autoStartMessage}</div>}
          </div>
          <div className="settings-card__action">
            {autoStartBusy && <Loader2 size={14} className="spin" />}
            <label className="toggle-switch">
              <input
                type="checkbox"
                checked={autoStart}
                disabled={autoStartBusy}
                onChange={(e) => void handleAutoStartToggle(e.target.checked)}
              />
              <div className="toggle-switch__track">
                <div className="toggle-switch__thumb" />
              </div>
            </label>
          </div>
        </div>

        {/* 系统托盘 */}
        <div className="settings-card">
          <div className="settings-card__icon"><Monitor size={18} /></div>
          <div className="settings-card__body">
            <div className="settings-card__title">系统托盘常驻</div>
            <div className="settings-card__desc">关闭主窗口后保持后台运行动态壁纸与桌面小组件，点击托盘图标可随时唤回主界面</div>
          </div>
          <div className="settings-card__action">
            <label className="toggle-switch toggle-switch--disabled" title="托盘是关闭主界面后唯一的入口">
              <input type="checkbox" checked disabled readOnly aria-label="系统托盘图标" />
              <div className="toggle-switch__track">
                <div className="toggle-switch__thumb" />
              </div>
            </label>
          </div>
        </div>
      </div>
    </div>
  )
}
