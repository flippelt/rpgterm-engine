// Rules profiles — let a scenario describe difficulty in a game system's own
// terms instead of bare numbers. A scenario opts in with
//   "rules": { "system": "d20modern", "security": "average" }
// and a locked file may say `security: exceptional` in its front-matter; the
// profile turns that into the flat fields the terminal already understands
// (`crackDC`, `checkDC`) plus a roll label (`crackLabel`, `checkLabel`) naming
// the skill and task. Explicit numbers on a file always win, so existing
// scenarios are untouched.
//
// Profile shape:
//   { id, name, actions: { crack?: Action, check?: Action, save?: Action } }
//   Action = { key, dcs: { [level]: number }, label: string | { [lang]: string } }
// `key` is the front-matter key (or scenario `rules` default, for locked files)
// holding the level; `dcs` maps a level to its DC (numeric levels such as a
// caliber are looked up as strings). Hosts register more profiles with
// registerRules() — e.g. a private one for a commercial system.
// `save` is the saving throw against a firewall guarding the file: it only
// applies to files that declare `firewall:` (→ `saveDC`, `saveLabel`).

// d20 Modern (MSRD, OGL 1.0a): Computer Use.
//   crack — Defeat Computer Security, DC by the level of the security program
//           defending the system (`security`).
//   check — Find File (locate what you're looking for), DC by the size of the
//           site (`site`): personal 10, small office 15, large office 20,
//           massive corporate 25.
const D20_MODERN = {
  id: 'd20modern',
  name: 'd20 Modern',
  actions: {
    crack: {
      key: 'security',
      dcs: { minimum: 20, average: 25, exceptional: 35, maximum: 40 },
      label: {
        en: 'Computer Use (Int) — Defeat Computer Security',
        pt: 'Computer Use (Int) — Burlar Segurança'
      }
    },
    check: {
      key: 'site',
      dcs: { personal: 10, 'small-office': 15, 'large-office': 20, 'massive-corporate': 25 },
      label: {
        en: 'Computer Use (Int) — Find File',
        pt: 'Computer Use (Int) — Localizar Arquivo'
      }
    }
  }
}

const ACTION_FIELDS = {
  crack: ['crackDC', 'crackLabel'],
  check: ['checkDC', 'checkLabel'],
  save: ['saveDC', 'saveLabel']
}

const registry = new Map([[D20_MODERN.id, D20_MODERN]])

// Add (or replace) a rules profile. Returns the profile.
export function registerRules(profile) {
  if (!profile || typeof profile.id !== 'string' || !profile.id) {
    throw new Error('registerRules: profile needs a string `id`')
  }
  if (!profile.actions || typeof profile.actions !== 'object') {
    throw new Error(`registerRules: profile "${profile.id}" needs \`actions\``)
  }
  for (const action of Object.keys(profile.actions)) {
    if (!ACTION_FIELDS[action]) throw new Error(`registerRules: unknown action "${action}" in "${profile.id}"`)
  }
  registry.set(profile.id, profile)
  return profile
}

export function getRules(id) {
  return (id && registry.get(id)) || null
}

export function listRules() {
  return Array.from(registry.values()).map(({ id, name }) => ({ id, name: name ?? id }))
}

const localize = (label, lang) =>
  typeof label === 'string' ? label : (label?.[lang] ?? label?.en ?? Object.values(label ?? {})[0] ?? '')

// Fields a profile adds to one file node: a DC where the file has none, and the
// roll label wherever that action has a DC. Returns {} when nothing applies.
export function resolveRules(rules, node, lang = 'en') {
  const profile = getRules(rules?.system)
  if (!profile || node?.type !== 'file') return {}
  const out = {}
  for (const [action, spec] of Object.entries(profile.actions)) {
    if (action === 'save' && !node.firewall) continue
    const [dcField, labelField] = ACTION_FIELDS[action]
    const level = node[spec.key] ?? (node.locked ? rules[spec.key] : undefined)
    const dc = level != null ? spec.dcs?.[String(level)] : undefined
    if (node[dcField] == null && dc != null) out[dcField] = dc
    if ((node[dcField] != null || dc != null) && node[labelField] == null) {
      const label = localize(spec.label, lang)
      if (label) out[labelField] = label
    }
  }
  return out
}

// Apply a scenario's rules profile to every file of a VFS. Returns the same
// object when there is no profile, or a shallow copy with resolved nodes.
export function applyRules(filesystem, rules, lang = 'en') {
  if (!filesystem || !getRules(rules?.system)) return filesystem
  const out = {}
  for (const [path, node] of Object.entries(filesystem)) {
    const extra = resolveRules(rules, node, lang)
    out[path] = Object.keys(extra).length ? { ...node, ...extra } : node
  }
  return out
}
