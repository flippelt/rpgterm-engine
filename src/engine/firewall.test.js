import { describe, it, expect, vi } from 'vitest'
import { runCommand, buildCheckLines, firewallName, firewallPending, firewallEffect } from './commands.js'
import { registerRules, resolveRules } from './rules.js'
import { composeCustomScenario } from './scenario.js'
import { makeT } from '../i18n/ui.js'

const guarded = {
  type: 'file', locked: true, crackDC: 15, crackAttempts: 3,
  firewall: 'Authorization Policy', saveDC: 12, firewallEffect: 'lockout'
}
const fs = {
  '/': { type: 'dir', children: ['vault.dat', 'open.dat', 'quick.dat'] },
  '/vault.dat': guarded,
  '/open.dat': { type: 'file', locked: true, crackDC: 10 },
  '/quick.dat': { type: 'file', locked: true, password: 'X', firewall: true, saveDC: 10 }
}

function makeCtx(over = {}) {
  return {
    theme: { id: 't', name: 'T', commands: {}, locks: {} },
    themes: [{ id: 't', name: 'T' }],
    fs,
    cwd: '/',
    unlocked: new Set(),
    unlock: vi.fn(),
    openCrackPrompt: vi.fn(),
    openFirewallPrompt: vi.fn(),
    firewallPassed: new Set(),
    crackAttempts: new Map(),
    t: makeT('en'),
    ...over
  }
}

describe('firewall helpers', () => {
  it('names the firewall', () => {
    expect(firewallName(guarded)).toBe('Authorization Policy')
    expect(firewallName({ firewall: true })).toBe('FIREWALL')
    expect(firewallName({})).toBeNull()
  })
  it('defaults the effect to alert', () => {
    expect(firewallEffect(guarded)).toBe('lockout')
    expect(firewallEffect({ firewallEffect: 'nuke' })).toBe('alert')
  })
  it('is pending only with a save DC, a host prompt, and not yet beaten', () => {
    const ctx = makeCtx()
    expect(firewallPending(ctx, '/vault.dat', guarded)).toBe(true)
    expect(firewallPending(makeCtx({ firewallPassed: new Set(['/vault.dat']) }), '/vault.dat', guarded)).toBe(false)
    expect(firewallPending(makeCtx({ openFirewallPrompt: undefined }), '/vault.dat', guarded)).toBe(false)
    expect(firewallPending(ctx, '/x', { firewall: 'Proxy' })).toBe(false)
  })
})

describe('crack on a guarded file', () => {
  it('asks for the save before the crack roll', () => {
    const ctx = makeCtx()
    const out = runCommand('crack vault.dat', ctx)
    expect(ctx.openFirewallPrompt).toHaveBeenCalledWith('/vault.dat', guarded)
    expect(ctx.openCrackPrompt).not.toHaveBeenCalled()
    expect(out[0].text).toContain('FIREWALL Authorization Policy triggered')
  })
  it('goes to the crack roll once the firewall is beaten', () => {
    const ctx = makeCtx({ firewallPassed: new Set(['/vault.dat']) })
    runCommand('crack vault.dat', ctx)
    expect(ctx.openFirewallPrompt).not.toHaveBeenCalled()
    expect(ctx.openCrackPrompt).toHaveBeenCalledWith('/vault.dat', guarded)
  })
  it('reports a lockout before the firewall triggers', () => {
    const ctx = makeCtx({ crackAttempts: new Map([['/vault.dat', 3]]) })
    const out = runCommand('crack vault.dat', ctx)
    expect(ctx.openFirewallPrompt).not.toHaveBeenCalled()
    expect(out[0].text).toContain('locked out')
  })
  it('guards instant cracks too', () => {
    const ctx = makeCtx()
    runCommand('crack quick.dat', ctx)
    expect(ctx.openFirewallPrompt).toHaveBeenCalledWith('/quick.dat', fs['/quick.dat'])
  })
  it('is ignored by hosts without a firewall prompt', () => {
    const ctx = makeCtx({ openFirewallPrompt: undefined })
    runCommand('crack vault.dat', ctx)
    expect(ctx.openCrackPrompt).toHaveBeenCalled()
  })
  it('leaves unguarded files alone', () => {
    const ctx = makeCtx()
    runCommand('crack open.dat', ctx)
    expect(ctx.openFirewallPrompt).not.toHaveBeenCalled()
    expect(ctx.openCrackPrompt).toHaveBeenCalled()
  })
})

describe('scan and GM sheet', () => {
  const theme = { id: 't', locks: {} }
  const text = (lines) => lines.map((l) => l.text).join('\n')
  it('a precise scan reveals the firewall; the DC only to the GM', () => {
    const node = { ...guarded, saveLabel: 'Intelligence saving throw' }
    const player = text(buildCheckLines(theme, '/vault.dat', node, { locked: true, t: makeT('en') }))
    expect(player).toContain('firewall: Authorization Policy ⚠')
    expect(player).toContain('save: Intelligence saving throw')
    const gm = text(buildCheckLines(theme, '/vault.dat', node, { locked: true, gm: true, t: makeT('en') }))
    expect(gm).toContain('(save DC 12)')
  })
  it('a hedged scan does not', () => {
    const lines = text(buildCheckLines(theme, '/vault.dat', guarded, { tier: 'ambiguous', locked: true, t: makeT('en') }))
    expect(lines).not.toContain('firewall:')
  })
})

describe('rules profile save action', () => {
  registerRules({
    id: 'test-fw',
    actions: {
      crack: { key: 'caliber', dcs: { 2: 15 }, label: 'Bypass' },
      save: { key: 'caliber', dcs: { 2: 12 }, label: { en: 'Int save', pt: 'Resistência de Int' } }
    }
  })
  it('fills saveDC and saveLabel only on files with a firewall', () => {
    const rules = { system: 'test-fw' }
    expect(resolveRules(rules, { type: 'file', caliber: 2, firewall: 'Tracer' })).toEqual({
      crackDC: 15, crackLabel: 'Bypass', saveDC: 12, saveLabel: 'Int save'
    })
    expect(resolveRules(rules, { type: 'file', caliber: 2 })).toEqual({ crackDC: 15, crackLabel: 'Bypass' })
  })
  it('works through a bundle with the scenario default level', () => {
    const theme = composeCustomScenario({
      id: 'fw', rules: { system: 'test-fw', caliber: 2 },
      files: { 'a.dat': '---\nlocked: true\nfirewall: Password\n---\nx' }
    }, 'pt')
    expect(theme.filesystem['/a.dat']).toMatchObject({ saveDC: 12, saveLabel: 'Resistência de Int', firewall: 'Password' })
  })
})
