import assert from 'node:assert/strict'
import test from 'node:test'
import { Context } from '@deepseek-ai/cordis'
import { apply } from '../src/client.js'

interface Registration {
  readonly options: { readonly name: string; readonly key?: string }
  readonly component: unknown
}

function fakeForm(): unknown {
  return {
    getSnapshot: () => ({
      status: 'ready',
      value: { compaction: true, thresholdRatio: 0.625 },
      base: { compaction: true, thresholdRatio: 0.625 },
      user: {},
      revision: 1,
      writable: true,
    }),
    subscribe: () => () => {},
    mutate: async () => true,
  }
}

test('client registers the dashboard and the bundle settings page when configForms serves this entry', async () => {
  const root = new Context()
  const registrations: Registration[] = []
  const calls: string[] = []
  const dispose = (): void => {}
  const slots = {
    inject(name: string, register: () => () => void) {
      calls.push(`inject:${name}`)
      return register()
    },
    register(options: { name: string; key?: string }, component: unknown) {
      calls.push(`register:${options.name}${options.key === undefined ? '' : `:${options.key}`}`)
      registrations.push({ options, component })
      return dispose
    },
  }
  let serve: ((served: ReadonlySet<string>) => () => void) | undefined
  const configForms = {
    get(id: string) {
      calls.push(`get:${id}`)
      return fakeForm()
    },
    whileServed(namespaces: readonly string[], register: (served: ReadonlySet<string>) => () => void) {
      calls.push(`whileServed:${namespaces.join(',')}`)
      serve = register
      return dispose
    },
  }
  root.provide('slots', slots)
  root.provide('configForms', configForms)
  const fiber = root.plugin({ apply })
  await fiber
  await new Promise(resolve => setTimeout(resolve, 0))

  assert.deepEqual(calls, [
    'inject:conversation.composer.dock',
    'register:conversation.composer.dock',
    'get:dsh-token-optimizer',
    'whileServed:dsh-token-optimizer',
  ])
  assert.equal(registrations.length, 1)
  assert.equal(registrations[0]?.options.name, 'conversation.composer.dock')

  assert.ok(serve, 'the settings page waits for whileServed to be invoked')
  const cancel = serve(new Set(['dsh-token-optimizer']))
  const settings = registrations.find(registration => registration.options.name === 'plugins.bundle.config')
  assert.equal(settings?.options.key, 'dsh-token-optimizer')
  assert.equal(typeof settings?.component, 'function')
  cancel()
  await fiber.dispose()
})

test('client keeps the dashboard when configForms is unavailable', async () => {
  const root = new Context()
  const registrations: Registration[] = []
  const slots = {
    inject(_name: string, register: () => () => void) {
      return register()
    },
    register(options: { name: string; key?: string }, component: unknown) {
      registrations.push({ options, component })
      return () => {}
    },
  }
  root.provide('slots', slots)
  const fiber = root.plugin({ apply })
  await fiber
  await new Promise(resolve => setTimeout(resolve, 0))
  assert.deepEqual(registrations.map(entry => entry.options.name), ['conversation.composer.dock'])
  await fiber.dispose()
})
