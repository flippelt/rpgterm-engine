# rpgterm-engine

[![npm](https://img.shields.io/npm/v/rpgterm-engine.svg)](https://www.npmjs.com/package/rpgterm-engine)
[![license](https://img.shields.io/npm/l/rpgterm-engine.svg)](./LICENSE)

Motor de lógica pura do [Immersive Terminal for RPGs](https://github.com/flippelt/Immersive-Terminal-for-RPGs),
extraído para ser **fonte única** — consumido tanto pelo terminal quanto pelo editor
[scenario-forge](https://github.com/flippelt/scenario-forge), acabando com o risco de
divergência de schema entre quem cria os cenários e quem os roda.

**Sem DOM, sem React, sem áudio.** ESM puro. O host injeta áudio e persistência via `ctx`.

## Instalação

```bash
npm install rpgterm-engine
```

> Pacote **ESM-only**. Importe com `import` (não `require`). Ele importa JSON internamente,
> então rode-o por um bundler (Vite/webpack/Rollup) ou por um runtime com suporte a JSON
> modules — em Node puro use `--experimental-json-modules` quando aplicável. No **Vitest**,
> os consumidores precisam de `test.server.deps.inline: [/rpgterm-engine/]` para o engine
> ser transformado dentro de `node_modules`.

## Conteúdo
- **Sistema de arquivos virtual** (`normalizePath`, `getNode`, `listDir`, `buildFilesystem`)
- **Interpretador de comandos** (`runCommand`, `complete`) — ls/cd/cat/crack/decrypt/unlock/check…
- **Mecânicas**: crack (força bruta / DC), tracer & recon (`effTracer`, `scanTier`), decrypt estilo Wordle (`scoreGuess`, `pickWord`, `isWin`, `rollLuck`)
- **Cenários** (`parseFrontMatter`, `composeTheme`, `composeCustomScenario`, `resolveThemeRef`, `applyDevice`) + 10 universos no seletor (`THEMES`) e o alias `dataslate` (dispositivo do Império) em `THEME_REGISTRY`. Universos: `alien`, `lancer`, `br`, `wh40k` (dispositivos `cogitator` / `dataslate`), `fallout`, `cprd`, `ibm`, `paranoia`, `expanse`, `eclipse`.
- **Perfis de regras** (`registerRules`, `getRules`, `listRules`, `resolveRules`, `applyRules`) — dificuldade descrita nos termos de um sistema de jogo; embutido: `d20modern`
- **Schema** (`src/schema/scenario.schema.json`, `src/schema/frontmatter.schema.json`, `validateBundle`) — contrato compartilhado com o terminal e o scenario-forge
- **Markdown → linhas** (`renderMarkdown`)
- **Compartilhamento** (`encodeBundle`, `decodeBundle`, `shareUrl`)
- **i18n** (`makeT`, `SUPPORTED_LANGS`)

A superfície pública completa (com tipos) está em [`src/index.d.ts`](./src/index.d.ts).

## Uso

```js
import { composeCustomScenario, runCommand } from 'rpgterm-engine'

const bundle = {
  theme: 'cprd',
  id: 'demo',
  files: { '/intel/blackbox.dat': '---\nlocked: true\npassword: OPEN\n---\nsegredo' },
}

// Monta o cenário no formato que o terminal renderiza (fs virtual + tema).
const scenario = composeCustomScenario(bundle)
```

### Áudio / persistência (opcional)
Os comandos `volume` e `hum` usam `ctx.audio` (adaptador injetável) e `ctx.persist(key, value)`.
Sem eles, funcionam como no-op — ideal para preview e testes. Exemplo de `ctx` mínimo para
`runCommand`:

```js
const ctx = {
  fs,                         // Vfs (de buildFilesystem)
  cwd: '/',
  theme,                      // skin de THEME_REGISTRY
  t: makeT('pt'),             // tradutor
  unlock: (path) => { /* … */ },
  // audio / persist são opcionais
}
runCommand('ls', ctx)
```

## Onde é usado
- **Immersive Terminal for RPGs** — o terminal jogável (UI React em cima deste motor).
- **[scenario-forge](https://flippelt.github.io/scenario-forge/)** — editor **web** que monta os cenários; tem um teste de paridade rodando
  contra este pacote, garantindo que o que o editor exporta é exatamente o que o terminal lê.

### Schema

O JSON Schema é a fonte do contrato. Importe o validador (zero deps) ou o
arquivo cru via subpath:

```js
import { validateBundle, validateScenario, validateFrontMatter } from 'rpgterm-engine'
import scenarioSchema from 'rpgterm-engine/schema'
import frontmatterSchema from 'rpgterm-engine/schema/frontmatter'

validateBundle(bundle)              // throws on a bad GM-pasted bundle
validateScenario(scenarioJson)      // string[] of path-prefixed errors
validateFrontMatter({ locked: true, crackDC: 12 })
```

`composeCustomScenario` valida o bundle contra o schema antes de montar o
tema. Campos extra são permitidos (round-trip de ferramentas); tipos errados
não.

### Perfis de regras

Um cenário pode descrever a dificuldade nos termos de um sistema em vez de
números soltos. O perfil converte para os campos que o terminal já entende
(`crackDC`, `checkDC`) e acrescenta o rótulo da rolagem (`crackLabel`,
`checkLabel`), mostrado no `check`:

```json
{ "rules": { "system": "d20modern", "security": "average", "site": "small-office" } }
```

```text
---
locked: true
security: exceptional
site: large-office
---
```

- O padrão do bloco `rules` vale para arquivos `locked` sem nível próprio; o
  front-matter do arquivo vence, e um `crackDC`/`checkDC` explícito vence tudo.
- **`d20modern`** (MSRD, OGL 1.0a): Computer Use — Defeat Computer Security,
  `security: minimum | average | exceptional | maximum` → CD 20 / 25 / 35 / 40
  no `crack`; Find File (localizar o arquivo), `site: personal | small-office |
  large-office | massive-corporate` → CD 10 / 15 / 20 / 25 no `check`.
- Outros sistemas entram pelo host com `registerRules({ id, name, actions: { crack, check, save } })`
  — cada ação é `{ key, dcs: { nível: CD }, label }` (níveis numéricos, como
  um calibre, são procurados como texto). Assim um perfil de sistema comercial
  fica no repositório privado que o usa.

### Firewalls

Um arquivo pode ser guardado por um firewall que dispara no `crack` e pede um
teste de resistência antes do ataque:

```text
---
locked: true
crackDC: 15
firewall: Authorization Policy
saveDC: 12
firewallEffect: lockout
---
```

- Com `saveDC` (ou a ação `save` de um perfil, que só vale para arquivos com
  `firewall:`), o `crack` chama `ctx.openFirewallPrompt(path, node)`. O host
  compara a rolagem: sucesso marca o arquivo em `ctx.firewallPassed` e segue
  para o crack; falha faz o ataque falhar e aplica `firewallEffect`:
  `alert` (padrão, nada além da falha), `lockout` (força bruta bloqueada) ou
  `trace` (arma o rastreador). `firewallMessage` troca o texto da falha.
- Hosts sem `openFirewallPrompt` ignoram o firewall e vão direto ao crack.
- O `check` preciso revela o firewall (com a CD do save no Modo Mestre), e a
  ficha do mestre mostra `firewall:<nome>/save<CD>`.

Hosts que carregam cenários do disco (`import.meta.glob`) devem chamar
`composeTheme(themeId, loadedScenario, lang)` — o engine aplica i18n, merge
da skin e o filesystem já construído. Não reimplemente isso no host.

## Dev
```bash
npm install
npm test          # vitest run
npm run test:watch
```

## Publicação
`npm version <patch|minor|major>` e empurrar a tag (`git push --follow-tags`) dispara o
workflow `publish.yml`. A autenticação é **OIDC** (trusted publisher) — não usa
`NPM_TOKEN` nem OTP. Uma vez no npmjs.com:

Package → Settings → Trusted Publisher → GitHub Actions

- Organization or user: `flippelt`
- Repository: `rpgterm-engine`
- Workflow filename: `publish.yml`
- Allowed actions: `npm publish`

## Licença
MIT © Felipe Lippelt
