import assert from 'node:assert/strict'
import test from 'node:test'
import {
  compactionValue,
  draftFrom,
  hasStoredThreshold,
  parseThreshold,
  planSettingsChanges,
  thresholdError,
  thresholdValue,
  type SettingsDraft,
} from '../src/settings.js'

const base = { compaction: true, thresholdRatio: 0.625 }

test('settings draft seeds from the effective values and the shipped defaults', () => {
  assert.deepEqual(draftFrom({ compaction: false, thresholdRatio: 0.7 }), {
    compaction: false,
    thresholdText: '0.7',
    resetThreshold: false,
  })
  assert.deepEqual(draftFrom({}), {
    compaction: true,
    thresholdText: '0.625',
    resetThreshold: false,
  })
  assert.equal(compactionValue({ compaction: false }), false)
  assert.equal(thresholdValue({}), 0.625)
  assert.equal(thresholdValue({ thresholdRatio: 2 }), 0.625)
})

test('unchanged drafts produce no write and no validation error', () => {
  const plan = planSettingsChanges(draftFrom(base), base, base)
  assert.deepEqual(plan.ops, [])
  assert.equal(plan.dirty, false)
  assert.equal(plan.invalid, false)
})

test('toggling compaction and changing the threshold stage separate writes', () => {
  const draft: SettingsDraft = {
    compaction: false,
    thresholdText: '0.5',
    resetThreshold: false,
  }
  const plan = planSettingsChanges(draft, base, base)
  assert.deepEqual(plan.ops, [
    { op: 'set', path: ['compaction'], value: false },
    { op: 'set', path: ['thresholdRatio'], value: 0.5 },
  ])
  assert.equal(plan.dirty, true)
  assert.equal(plan.invalid, false)
})

test('threshold validation accepts (0, 1] and rejects empty, non-numeric, and out-of-range drafts', () => {
  assert.equal(parseThreshold(' 0.25 '), 0.25)
  assert.equal(parseThreshold('1'), 1)
  assert.equal(parseThreshold('0'), undefined)
  assert.equal(parseThreshold('1.01'), undefined)
  assert.equal(parseThreshold(''), undefined)
  assert.equal(parseThreshold('abc'), undefined)
  assert.equal(thresholdError('0'), '阈值必须大于 0 且不超过 1')
  assert.equal(thresholdError(''), '请输入 0 到 1 之间的数字')
})

test('an invalid threshold marks the draft dirty and invalid while keeping the other staged edit', () => {
  const plan = planSettingsChanges({
    compaction: false,
    thresholdText: '1.5',
    resetThreshold: false,
  }, base, base)
  assert.equal(plan.invalid, true)
  assert.equal(plan.dirty, true)
  assert.deepEqual(plan.ops, [{ op: 'set', path: ['compaction'], value: false }])
  assert.match(plan.thresholdError ?? '', /阈值必须/)
})

test('restoring the threshold drops a stored override and otherwise writes nothing', () => {
  const withOverride = planSettingsChanges({
    compaction: true,
    thresholdText: '0.625',
    resetThreshold: true,
  }, { compaction: true, thresholdRatio: 0.5 }, { thresholdRatio: 0.5 })
  assert.deepEqual(withOverride.ops, [{ op: 'unset', path: ['thresholdRatio'] }])

  const withoutOverride = planSettingsChanges({
    compaction: true,
    thresholdText: '0.625',
    resetThreshold: true,
  }, base, {})
  assert.deepEqual(withoutOverride.ops, [])
  assert.equal(withoutOverride.dirty, false)
  assert.equal(hasStoredThreshold({ thresholdRatio: 0.625 }), true)
  assert.equal(hasStoredThreshold({ compaction: true }), false)
})

test('a threshold edited to the current value is not written even when its formatting differs', () => {
  const plan = planSettingsChanges({
    compaction: true,
    thresholdText: ' 0.6250 ',
    resetThreshold: false,
  }, base, base)
  assert.deepEqual(plan.ops, [])
  assert.equal(plan.dirty, false)
})

test('a threshold at or below an enabled tail retention ratio is rejected before saving', () => {
  const retained = {
    compaction: true,
    thresholdRatio: 0.625,
    retainTail: true,
    retainRatio: 0.5,
  }
  const blocked = planSettingsChanges({
    compaction: true,
    thresholdText: '0.4',
    resetThreshold: false,
  }, retained, {})
  assert.equal(blocked.invalid, true)
  assert.match(blocked.retentionError ?? '', /retainRatio（0\.5）.*0\.4/)
  assert.deepEqual(blocked.ops, [{ op: 'set', path: ['thresholdRatio'], value: 0.4 }])

  const equal = planSettingsChanges({
    compaction: true,
    thresholdText: '0.5',
    resetThreshold: false,
  }, retained, {})
  assert.equal(equal.invalid, true)
  assert.match(equal.retentionError ?? '', /必须低于/)

  const allowed = planSettingsChanges({
    compaction: true,
    thresholdText: '0.6',
    resetThreshold: false,
  }, retained, {})
  assert.equal(allowed.invalid, false)
  assert.equal(allowed.retentionError, undefined)
})

test('tail retention does not block turning early compaction off or token retention', () => {
  const retained = {
    compaction: true,
    thresholdRatio: 0.625,
    retainTail: true,
    retainRatio: 0.5,
  }
  const off = planSettingsChanges({
    compaction: false,
    thresholdText: '0.4',
    resetThreshold: false,
  }, retained, {})
  assert.equal(off.invalid, false)
  assert.equal(off.retentionError, undefined)

  const tokens = planSettingsChanges({
    compaction: true,
    thresholdText: '0.4',
    resetThreshold: false,
  }, { ...retained, retainTokens: 4096 }, {})
  assert.equal(tokens.invalid, false)
  assert.equal(tokens.retentionError, undefined)
})

test('model policies that inherit the new threshold are checked against their resolved retention', () => {
  const inherited = {
    compaction: true,
    thresholdRatio: 0.625,
    modelPolicies: [
      { provider: 'deepseek', model: 'chat', retainTail: true, retainRatio: 0.6 },
      { provider: 'other', model: 'model', thresholdRatio: 0.8, retainTail: true, retainRatio: 0.6 },
    ],
  }
  const blocked = planSettingsChanges({
    compaction: true,
    thresholdText: '0.5',
    resetThreshold: false,
  }, inherited, {})
  assert.equal(blocked.invalid, true)
  assert.match(blocked.retentionError ?? '', /deepseek\/chat/)
  assert.match(blocked.retentionError ?? '', /0\.6.*0\.5/)

  const independent = planSettingsChanges({
    compaction: true,
    thresholdText: '0.7',
    resetThreshold: false,
  }, { ...inherited, modelPolicies: [inherited.modelPolicies[1]] }, {})
  assert.equal(independent.invalid, false)
  assert.equal(independent.retentionError, undefined)
})

test('a model policy inherits the root retention form when it only enables retainTail', () => {
  const policyOnly = {
    compaction: true,
    thresholdRatio: 0.625,
    retainRatio: 0.5,
    modelPolicies: [{ provider: 'deepseek', model: 'chat', retainTail: true }],
  }
  const blocked = planSettingsChanges({
    compaction: true,
    thresholdText: '0.4',
    resetThreshold: false,
  }, policyOnly, {})
  assert.equal(blocked.invalid, true)
  assert.match(blocked.retentionError ?? '', /deepseek\/chat/)
  assert.match(blocked.retentionError ?? '', /0\.5/)
})

test('restoring the default threshold validates the inherited base value', () => {
  const current = {
    compaction: true,
    thresholdRatio: 0.4,
    retainTail: true,
    retainRatio: 0.5,
  }
  const blocked = planSettingsChanges({
    compaction: true,
    thresholdText: '0.4',
    resetThreshold: true,
  }, current, { thresholdRatio: 0.4 }, { compaction: true, thresholdRatio: 0.5 })
  assert.equal(blocked.invalid, true)
  assert.match(blocked.retentionError ?? '', /0\.5.*0\.5/)

  const allowed = planSettingsChanges({
    compaction: true,
    thresholdText: '0.4',
    resetThreshold: true,
  }, current, { thresholdRatio: 0.4 }, { compaction: true, thresholdRatio: 0.625 })
  assert.equal(allowed.invalid, false)
  assert.equal(allowed.retentionError, undefined)
})
