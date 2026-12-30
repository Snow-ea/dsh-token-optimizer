import * as React from 'react'
import type { Context } from '@deepseek-ai/cordis'
import type { PropsRuntime } from '@deepseek-ai/dsh-client-ui-slots'
import type { TokenOptimizerProjection } from './projection.js'
import type {} from '@deepseek-ai/dsh-client-ui-conversation/client'
import type {} from '@deepseek-ai/dsh-client-ui-renderer/client'
import type {} from '@deepseek-ai/dsh-client-ui-session/client'
import { SettingsPage } from './settings-page.js'
import {
  SETTINGS_ENTRY_ID,
  type ConfigFormsService,
  type TokenOptimizerSettings,
} from './settings.js'

export const inject = ['slots'] as const

type DashboardProps = PropsRuntime<'conversation.composer.dock'>

/** The owner props DSH passes when it renders a bundle's configuration page. */
interface SettingsSlotProps {
  readonly view: 'summary' | 'page'
}

/**
 * The two slot operations this page uses. DSH's plugin-manager client packages
 * are not runtime imports of a third-party bundle, so the minimal structural
 * contract keeps this package free of their type-only closure.
 */
interface ConfigurationSlots {
  inject(name: string, register: () => () => void): () => void
  register(
    options: { readonly name: string; readonly key: string },
    component: (props: SettingsSlotProps) => React.ReactElement,
  ): () => void
}

interface DashboardValues {
  readonly optimizer: TokenOptimizerProjection
  readonly fallback: boolean
}

function integer(value: number): string {
  return Math.max(0, Math.round(value)).toLocaleString()
}

function Metric({
  label,
  value,
  title,
}: {
  label: string
  value: string
  title?: string
}): React.ReactElement {
  const accessible = title === undefined ? `${label}：${value}` : `${label}：${value}。${title}`
  return React.createElement(
    'span',
    {
      ...(title === undefined ? {} : { title }),
      'aria-label': accessible,
      style: {
        display: 'inline-flex',
        alignItems: 'baseline',
        gap: 4,
        whiteSpace: 'nowrap',
      },
    },
    React.createElement(
      'span',
      { style: { color: 'var(--dsw-alias-label-tertiary)', fontSize: 11 } },
      label,
    ),
    React.createElement(
      'strong',
      { style: { color: 'var(--dsw-alias-label-secondary)', fontSize: 11, fontWeight: 600 } },
      value,
    ),
  )
}

/**
 * Composer dock contribution. DSH already owns the round/step/speed, token
 * total/cache-hit, and context-occupancy readings; this keeps only the three
 * readings unique to this plugin. The container consumes the space left after
 * those native readings instead of claiming a full-width flex basis, so the
 * plugin can no longer squeeze native statistics into truncation.
 */
function TokenOptimizerDashboard(props: DashboardProps): React.ReactElement {
  const projected = props.useProjection('tokenOptimizer')
  const values: DashboardValues = {
    optimizer: projected ?? {
      originalChars: 0,
      retainedChars: 0,
      savedChars: 0,
      savedTokens: 0,
      compressedResults: 0,
      spilledResults: 0,
      compactionCount: 0,
      compactedTokens: 0,
    },
    fallback: projected === undefined,
  }
  const savedTokens = values.optimizer.savedTokens + values.optimizer.compactedTokens
  const suffix = values.fallback ? ' (等待会话投影)' : ''

  return React.createElement(
    'div',
    {
      'data-dsh-token-optimizer': 'dashboard',
      title: 'Token 节省、压缩与 Spill 统计',
      style: {
        boxSizing: 'border-box',
        flex: '1 1 0',
        minWidth: 0,
        maxWidth: 'var(--dsh-composer-card-max-width)',
        padding: '0 4px',
        display: 'flex',
        flexWrap: 'wrap',
        alignItems: 'center',
        justifyContent: 'flex-end',
        gap: '4px 12px',
        lineHeight: '18px',
      },
    },
    React.createElement(Metric, {
      label: 'Token 节省',
      value: `~${integer(savedTokens)}${suffix}`,
      title: `合计节省（估算）：工具结果压缩 ~${integer(values.optimizer.savedTokens)} + 上下文压缩 ${integer(values.optimizer.compactedTokens)}。`,
    }),
    React.createElement(Metric, {
      label: '压缩',
      value: `${integer(values.optimizer.compressedResults)} 次`,
      title: '经过有损压缩的工具结果数，包含 Spill。',
    }),
    values.optimizer.spilledResults > 0
      ? React.createElement(Metric, {
          label: 'Spill',
          value: `${integer(values.optimizer.spilledResults)} 次`,
          title: '进入大结果预览并写入可恢复归档的次数。',
        })
      : null,
  )
}

/**
 * Register the compaction form on the plugin's own settings tab while DSH
 * serves this row's volatile settings. Older deployments without the settings
 * service or the plugin page simply never enter this optional child scope.
 */
function registerSettingsPage(ctx: Context): void {
  ctx.inject(['configForms', 'slots'], (settingsCtx) => {
    const configForms = (settingsCtx as unknown as { configForms: ConfigFormsService }).configForms
    const slots = settingsCtx.slots as unknown as ConfigurationSlots
    const form = configForms.get<TokenOptimizerSettings>(SETTINGS_ENTRY_ID)
    settingsCtx.effect(
      () => configForms.whileServed([SETTINGS_ENTRY_ID], () =>
        slots.inject('plugins.bundle.config', () =>
          slots.register(
            { name: 'plugins.bundle.config', key: SETTINGS_ENTRY_ID },
            (slotProps: SettingsSlotProps) =>
              React.createElement(SettingsPage, { view: slotProps.view, form }),
          ),
        ),
      ),
      'dsh-token-optimizer: compaction settings page',
    )
  })
}

export function apply(ctx: Context): void {
  ctx.slots.inject('conversation.composer.dock', () =>
    ctx.slots.register(
      {
        name: 'conversation.composer.dock',
        id: 'dsh-token-optimizer',
        order: 20,
      },
      TokenOptimizerDashboard,
    ),
  )
  registerSettingsPage(ctx)
}
