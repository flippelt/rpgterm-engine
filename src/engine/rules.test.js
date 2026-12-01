import { describe, it, expect } from 'vitest'
import { registerRules, getRules, listRules, resolveRules, applyRules } from './rules.js'
import { composeCustomScenario } from './scenario.js'
import { buildCheckLines } from './commands.js'
import { makeT } from '../i18n/ui.js'

const D20 = { system: 'd20modern' }

describe('resolveRules (d20 Modern)', () => {
  it('turns a file security level into a Defeat Computer Security DC and label', () => {
    const node = { type: 'file', locked: true, security: 'exceptional' }
    expect(resolveRules(D20, node)).toEqual({
      crackDC: 35,
      crackLabel: 'Computer Use (Int) — Defeat Computer Security'
    })
  })
  it('covers every MSRD security level', () => {
    const dc = (security) => resolveRules(D20, { type: 'file', security }).crackDC
    expect([dc('minimum'), dc('average'), dc('exceptional'), dc('maximum')]).toEqual([20, 25, 35, 40])
  })
  it('uses the scenario default for locked files only', () => {
    const rules = { system: 'd20modern', security: 'average' }
    expect(resolveRules(rules, { type: 'file', locked: true }).crackDC).toBe(25)
    expect(resolveRules(rules, { type: 'file' })).toEqual({})
  })
  it('keeps an explicit crackDC, but still labels the roll', () => {
    const node = { type: 'file', locked: true, crackDC: 18, security: 'maximum' }
    expect(resolveRules(D20, node)).toEqual({ crackLabel: 'Computer Use (Int) — Defeat Computer Security' })
  })
  it('keeps an explicit label', () => {
    const node = { type: 'file', security: 'minimum', crackLabel: 'Hack the planet' }
    expect(resolveRules(D20, node)).toEqual({ crackDC: 20 })
  })
  it('localizes the label', () => {
    expect(resolveRules(D20, { type: 'file', security: 'minimum' }, 'pt').crackLabel)
      .toBe('Computer Use (Int) — Burlar Segurança')
  })
  it('turns a site size into a Find File check DC and label', () => {
    const node = { type: 'file', locked: true, site: 'large-office' }
    expect(resolveRules(D20, node)).toEqual({
      checkDC: 20,
      checkLabel: 'Computer Use (Int) — Find File'
    })
    expect(resolveRules(D20, node, 'pt').checkLabel).toBe('Computer Use (Int) — Localizar Arquivo')
  })
  it('covers every MSRD site size', () => {
    const dcs = ['personal', 'small-office', 'large-office', 'massive-corporate']
      .map((site) => resolveRules(D20, { type: 'file', site }).checkDC)
    expect(dcs).toEqual([10, 15, 20, 25])
  })
  it('combines security and site; the scenario default site applies to locked files', () => {
    const rules = { system: 'd20modern', security: 'average', site: 'personal' }
    expect(resolveRules(rules, { type: 'file', locked: true, site: 'massive-corporate' })).toEqual({
      crackDC: 25,
      crackLabel: 'Computer Use (Int) — Defeat Computer Security',
      checkDC: 25,
      checkLabel: 'Computer Use (Int) — Find File'
    })
    expect(resolveRules(rules, { type: 'file', locked: true }).checkDC).toBe(10)
    expect(resolveRules(rules, { type: 'file' })).toEqual({})
  })
  it('ignores unknown levels, systems, and directories', () => {
    expect(resolveRules(D20, { type: 'file', security: 'paranoid' })).toEqual({})
    expect(resolveRules(D20, { type: 'file', site: 'galactic' })).toEqual({})
    expect(resolveRules({ system: 'nope' }, { type: 'file', security: 'average' })).toEqual({})
    expect(resolveRules(null, { type: 'file', security: 'average' })).toEqual({})
    expect(resolveRules(D20, { type: 'dir', children: [] })).toEqual({})
  })
})

describe('registerRules', () => {
  it('adds a profile with numeric levels and a check action', () => {
    registerRules({
      id: 'test-caliber',
      name: 'Test',
      actions: {
        crack: { key: 'caliber', dcs: { 1: 13, 2: 15 }, label: 'Bypass' },
        check: { key: 'caliber', dcs: { 1: 13, 2: 15 }, label: { en: 'Detect' } }
      }
    })
    expect(getRules('test-caliber').name).toBe('Test')
    expect(listRules().map((r) => r.id)).toContain('test-caliber')
    expect(resolveRules({ system: 'test-caliber' }, { type: 'file', caliber: 2 })).toEqual({
      crackDC: 15, crackLabel: 'Bypass', checkDC: 15, checkLabel: 'Detect'
    })
  })
  it('rejects malformed profiles', () => {
    expect(() => registerRules({})).toThrow()
    expect(() => registerRules({ id: 'x' })).toThrow()
    expect(() => registerRules({ id: 'x', actions: { hack: {} } })).toThrow()
  })
})

describe('applyRules', () => {
  it('returns the same VFS without a profile', () => {
    const fs = { '/a': { type: 'file', security: 'average' } }
    expect(applyRules(fs, null)).toBe(fs)
  })
  it('resolves only the files that need it', () => {
    const plain = { type: 'file', content: 'hi' }
    const fs = { '/': { type: 'dir', children: ['a', 'b'] }, '/a': plain, '/b': { type: 'file', security: 'maximum' } }
    const out = applyRules(fs, D20)
    expect(out['/a']).toBe(plain)
    expect(out['/b'].crackDC).toBe(40)
  })
})

describe('composeCustomScenario with rules', () => {
  const bundle = {
    id: 'd20m-demo',
    theme: 'ibm',
    rules: { system: 'd20modern', security: 'average' },
    files: {
      'vault.dat': '---\nlocked: true\nsecurity: exceptional\nsite: large-office\n---\nsecret',
      'mail.txt': '---\nlocked: true\n---\nnote',
      'readme.txt': 'open'
    }
  }
  it('fills DCs and labels from the profile', () => {
    const theme = composeCustomScenario(bundle)
    expect(theme.rules).toEqual({ system: 'd20modern', security: 'average' })
    expect(theme.filesystem['/vault.dat'].crackDC).toBe(35)
    expect(theme.filesystem['/vault.dat'].checkDC).toBe(20)
    expect(theme.filesystem['/mail.txt'].checkDC).toBeUndefined()
    expect(theme.filesystem['/mail.txt'].crackDC).toBe(25)
    expect(theme.filesystem['/readme.txt'].crackDC).toBeUndefined()
  })
  it('shows the roll on a scan', () => {
    const theme = composeCustomScenario(bundle)
    const lines = buildCheckLines(theme, '/vault.dat', theme.filesystem['/vault.dat'], { locked: true, t: makeT('en') })
    expect(lines.map((l) => l.text).join('\n')).toContain('roll: Computer Use (Int) — Defeat Computer Security')
  })
  it('leaves scenarios without rules untouched', () => {
    const theme = composeCustomScenario({ id: 'plain', files: { 'x.txt': '---\nlocked: true\ncrackDC: 12\n---\nx' } })
    expect(theme.rules).toBeNull()
    expect(theme.filesystem['/x.txt'].crackDC).toBe(12)
    expect(theme.filesystem['/x.txt'].crackLabel).toBeUndefined()
  })
})
