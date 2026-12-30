import * as React from 'react'
import {
  draftFrom,
  parseThreshold,
  planSettingsChanges,
  thresholdValue,
  type SettingsForm,
  type SettingsDraft,
  type TokenOptimizerSettings,
} from './settings.js'

export interface SettingsPageProps {
  readonly view: 'summary' | 'page'
  readonly form: SettingsForm<TokenOptimizerSettings>
}

const SETTINGS_CSS = `
.dsh-to-settings { display: flex; flex-direction: column; font-size: 13px; color: var(--dsw-alias-label-primary); }
.dsh-to-settings * { box-sizing: border-box; }
.dsh-to-field { display: flex; flex-direction: column; gap: 6px; padding: 12px 0; }
.dsh-to-field:first-of-type { padding-top: 0; }
.dsh-to-field + .dsh-to-field { border-top: 0.5px solid var(--dsw-alias-border-l2); }
.dsh-to-head { display: flex; align-items: center; gap: 8px; min-height: 24px; }
.dsh-to-label { flex: 1; min-width: 0; font-size: 13px; font-weight: 500; line-height: 1.5; color: var(--dsw-alias-label-primary); }
.dsh-to-badges { display: inline-flex; align-items: center; gap: 8px; flex: none; }
.dsh-to-badge { padding: 0 7px; border-radius: 999px; background: var(--dsw-alias-bg-layer-4); color: var(--dsw-alias-label-secondary); font-size: 11px; line-height: 1.5; }
.dsh-to-reset { border: none; background: none; padding: 0; font: inherit; font-size: 12px; line-height: 1.5; color: var(--dsw-alias-label-secondary); cursor: pointer; }
.dsh-to-reset:hover:not(:disabled) { color: var(--dsw-alias-label-primary); }
.dsh-to-reset:disabled { opacity: 0.5; cursor: default; }
.dsh-to-hint { margin: 0; font-size: 12px; line-height: 1.5; color: var(--dsw-alias-label-tertiary); }
.dsh-to-error { margin: 0; font-size: 12px; line-height: 1.5; color: var(--dsw-alias-state-error-primary); }
.dsh-to-input { width: 100%; height: 34px; padding: 0 12px; border: 0.5px solid var(--dsw-alias-border-l4); border-radius: var(--dsw-radius-md); background: var(--dsw-alias-bg-layer-3); font: inherit; font-size: 13px; line-height: 1.5; color: var(--dsw-alias-label-primary); font-variant-numeric: tabular-nums; }
.dsh-to-input:focus-visible { outline: none; border-color: var(--dsw-alias-state-business-primary); }
.dsh-to-input:disabled { color: var(--dsw-alias-label-tertiary); cursor: default; }
.dsh-to-input[aria-invalid='true'] { border-color: var(--dsw-alias-state-error-primary); }
.dsh-to-switch { position: relative; flex: 0 0 auto; width: 36px; height: 20px; padding: 2px; border: 0; border-radius: 999px; background: var(--dsw-alias-border-l3); cursor: pointer; }
.dsh-to-switch[aria-checked='true'] { background: var(--dsw-alias-brand-primary); }
.dsh-to-switch:disabled { cursor: default; opacity: 0.5; }
.dsh-to-thumb { display: block; width: 16px; height: 16px; border-radius: 50%; background: var(--dsw-alias-switch-thumb); transition: transform 120ms ease; }
.dsh-to-switch[aria-checked='true'] .dsh-to-thumb { background: var(--dsw-alias-label-primary-foreground); transform: translateX(16px); }
.dsh-to-footer { display: flex; align-items: center; flex-wrap: wrap; gap: 8px; padding-top: 16px; }
.dsh-to-status { flex: 1; min-width: 0; margin: 0; font-size: 12px; line-height: 1.5; color: var(--dsw-alias-label-tertiary); }
.dsh-to-save-error { margin: 12px 0 0; font-size: 12px; line-height: 1.5; color: var(--dsw-alias-label-error); }
.dsh-to-save-note { margin: 12px 0 0; font-size: 12px; line-height: 1.5; color: var(--dsw-alias-label-secondary); }
.dsh-to-save { appearance: none; border: 1px solid transparent; border-radius: var(--dsw-radius-md); padding: 5px 14px; font: inherit; font-size: 13px; line-height: 1.5; cursor: pointer; background: var(--dsw-alias-label-primary); color: var(--dsw-alias-bg-layer-3); }
.dsh-to-save:disabled { opacity: 0.4; cursor: default; }
.dsh-to-discard { appearance: none; border: 1px solid var(--dsw-alias-border-l4); border-radius: var(--dsw-radius-md); padding: 5px 12px; font: inherit; font-size: 13px; line-height: 1.5; background: transparent; color: var(--dsw-alias-label-secondary); cursor: pointer; }
.dsh-to-discard:disabled { opacity: 0.4; cursor: default; }
.dsh-to-reset:focus-visible, .dsh-to-save:focus-visible, .dsh-to-discard:focus-visible { outline: var(--dsw-focus-ring-width) solid var(--dsw-focus-ring-color, var(--dsw-alias-state-business-primary)); outline-offset: 1px; }
.dsh-to-switch:focus-visible { outline: var(--dsw-focus-ring-width) solid var(--dsw-focus-ring-color, var(--dsw-alias-state-business-primary)); outline-offset: 2px; }
@media (prefers-reduced-motion: reduce) { .dsh-to-thumb { transition: none; } }
`

function statusLine(text: string, role: 'status' | 'alert' = 'status'): React.ReactElement {
  return React.createElement('p', { className: 'dsh-to-status', role }, text)
}

/**
 * The Token Optimizer page's configuration form. DSH supplies the settings
 * transport; this component only edits the compaction switch and its trigger
 * threshold, staging both until Save.
 */
export function SettingsPage(props: SettingsPageProps): React.ReactElement {
  const { form } = props
  const subscribe = React.useCallback((listener: () => void) => form.subscribe(listener), [form])
  const getSnapshot = React.useCallback(() => form.getSnapshot(), [form])
  const snapshot = React.useSyncExternalStore(subscribe, getSnapshot, getSnapshot)
  const [draft, setDraft] = React.useState<SettingsDraft | null>(null)
  const [saving, setSaving] = React.useState(false)
  const [failed, setFailed] = React.useState(false)
  const [saved, setSaved] = React.useState(false)
  const baseline = React.useRef<number | undefined>(undefined)

  const current = snapshot.value
  const ready = snapshot.status === 'ready' && current !== undefined
  const writable = snapshot.writable
  const activeDraft = draft ?? draftFrom(current)
  const plan = planSettingsChanges(activeDraft, current, snapshot.user, snapshot.base)
  const thresholdInvalid = plan.thresholdError !== undefined
  const baseThreshold = thresholdValue(snapshot.base)
  const currentThreshold = thresholdValue(current)
  const parsedDraftThreshold = activeDraft.resetThreshold ? undefined : parseThreshold(activeDraft.thresholdText)
  // The config editor writes the full row when any field differs from the
  // inherited config, so the user layer can carry a threshold equal to the
  // bundle default. Badge only a stored value that differs from the default
  // and is not currently staged for reset; typing a replacement is not an
  // override until Save succeeds.
  const thresholdWillOverride = currentThreshold !== baseThreshold && !activeDraft.resetThreshold
  const draftThresholdDiffers = parsedDraftThreshold === undefined
    ? activeDraft.thresholdText.trim() !== String(baseThreshold)
    : parsedDraftThreshold !== baseThreshold
  const showReset = writable && !activeDraft.resetThreshold
    && (draft === null ? currentThreshold !== baseThreshold : draftThresholdDiffers)
  const editing = draft !== null
  const blocked = !writable || saving

  const beginEdit = (patch: Partial<SettingsDraft>): void => {
    setFailed(false)
    setSaved(false)
    if (draft === null) {
      baseline.current = snapshot.revision
      setDraft({ ...draftFrom(current), ...patch })
    } else {
      setDraft({ ...draft, ...patch })
    }
  }

  const discard = (): void => {
    setDraft(null)
    baseline.current = undefined
    setFailed(false)
    setSaved(false)
  }

  const save = (): void => {
    if (blocked || !plan.dirty || plan.invalid || plan.ops.length === 0) return
    setSaving(true)
    setFailed(false)
    setSaved(false)
    void (async () => {
      try {
        const accepted = await form.mutate(plan.ops, baseline.current)
        if (accepted) {
          setDraft(null)
          baseline.current = undefined
          setSaved(true)
        } else {
          baseline.current = form.getSnapshot().revision
          setFailed(true)
        }
      } catch {
        baseline.current = form.getSnapshot().revision
        setFailed(true)
      } finally {
        setSaving(false)
      }
    })()
  }

  if (props.view === 'summary') {
    return React.createElement('span', null, '提前压缩开关与触发阈值')
  }

  if (!ready) {
    return React.createElement(
      'div',
      { className: 'dsh-to-settings' },
      React.createElement('style', null, SETTINGS_CSS),
      snapshot.status === 'unavailable'
        ? statusLine('设置暂不可用。')
        : statusLine('正在读取设置…'),
    )
  }

  const switchDisabled = blocked
  const inputDisabled = blocked

  return React.createElement(
    'div',
    { className: 'dsh-to-settings', 'data-dsh-token-optimizer': 'settings' },
    React.createElement('style', null, SETTINGS_CSS),
    !writable ? statusLine('当前 profile 的配置不可写。') : null,
    React.createElement(
      'div',
      { className: 'dsh-to-field', 'data-settings-field': 'compaction' },
      React.createElement(
        'div',
        { className: 'dsh-to-head' },
        React.createElement(
          'span',
          { className: 'dsh-to-label', id: 'dsh-to-compaction-label' },
          '上下文提前压缩',
        ),
        React.createElement(
          'button',
          {
            type: 'button',
            role: 'switch',
            className: 'dsh-to-switch',
            'aria-checked': activeDraft.compaction,
            'aria-labelledby': 'dsh-to-compaction-label',
            'aria-describedby': 'dsh-to-compaction-hint',
            disabled: switchDisabled,
            onClick: () => beginEdit({ compaction: !activeDraft.compaction }),
          },
          React.createElement('span', { className: 'dsh-to-thumb' }),
        ),
      ),
      React.createElement(
        'p',
        { className: 'dsh-to-hint', id: 'dsh-to-compaction-hint' },
        '开启后，本插件在上下文达到阈值时提前压缩。关闭只停用本插件的提前压缩，工具结果压缩、Spill 与 retrieve_spill 仍照常工作；DSH 自带的 90% 兜底压缩仍会生效。',
      ),
    ),
    React.createElement(
      'div',
      { className: 'dsh-to-field', 'data-settings-field': 'threshold' },
      React.createElement(
        'div',
        { className: 'dsh-to-head' },
        React.createElement('label', { className: 'dsh-to-label', htmlFor: 'dsh-to-threshold' }, '触发阈值'),
        React.createElement(
          'span',
          { className: 'dsh-to-badges' },
          thresholdWillOverride
            ? React.createElement('span', { className: 'dsh-to-badge' }, '已覆盖')
            : null,
          showReset
            ? React.createElement(
                'button',
                {
                  type: 'button',
                  className: 'dsh-to-reset',
                  disabled: blocked,
                  onClick: () => beginEdit({ thresholdText: String(baseThreshold), resetThreshold: true }),
                },
                '恢复默认',
              )
            : null,
        ),
      ),
      React.createElement('input', {
        id: 'dsh-to-threshold',
        type: 'number',
        inputMode: 'decimal',
        step: 'any',
        max: '1',
        className: 'dsh-to-input',
        value: activeDraft.thresholdText,
        disabled: inputDisabled,
        'aria-invalid': thresholdInvalid,
        'aria-describedby': thresholdInvalid ? 'dsh-to-threshold-error' : 'dsh-to-threshold-hint',
        onChange: (event: React.ChangeEvent<HTMLInputElement>) => {
          beginEdit({ thresholdText: event.target.value, resetThreshold: false })
        },
      }),
      thresholdInvalid
        ? React.createElement('p', { className: 'dsh-to-error', id: 'dsh-to-threshold-error', role: 'alert' }, plan.thresholdError)
        : null,
      React.createElement(
        'p',
        { className: 'dsh-to-hint', id: 'dsh-to-threshold-hint' },
        '上下文占用达到该比例时提前压缩。默认 0.625（62.5%），有效范围 (0, 1]；设置过高可能受模型上下文窗口和 headroom 限制。',
      ),
    ),
    plan.retentionError !== undefined
      ? React.createElement('p', { className: 'dsh-to-save-error', role: 'alert' }, plan.retentionError)
      : null,
    failed
      ? React.createElement('p', { className: 'dsh-to-save-error', role: 'alert' }, '保存失败：设置未写入，请重试。')
      : null,
    saved
      ? React.createElement('p', { className: 'dsh-to-save-note', role: 'status' }, '已保存')
      : null,
    React.createElement(
      'div',
      { className: 'dsh-to-footer' },
      React.createElement(
        'button',
        {
          type: 'button',
          className: 'dsh-to-save',
          disabled: blocked || !plan.dirty || plan.invalid || plan.ops.length === 0,
          onClick: save,
        },
        saving ? '保存中…' : '保存',
      ),
      editing && plan.dirty
        ? React.createElement(
            'button',
            { type: 'button', className: 'dsh-to-discard', disabled: saving, onClick: discard },
            '放弃修改',
          )
        : null,
    ),
  )
}
