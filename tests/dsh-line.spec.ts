import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import semver from 'semver'
import { describe, expect, it } from 'vitest'

/**
 * Guard the declared DSH host line: the lower bound, the upper bound, and the
 * `engines.dsh` gate that DSH actually evaluates.
 *
 * 0.3.0 线是当前桌面端宿主（0.3.0-rc.2）。dsh-* 包在这条线上彼此以精确版本
 * 声明 peer，所以范围只需开当前这一条：
 * `>=0.3.0-rc.2 <0.4.0-0`。上界必须写成 `<0.4.0-0`，否则 node-semver 的预发布
 * 语义会放行整条 0.4.0 预发布线。
 *
 * 这些用例读 `package.json` 而不是导入源码：要断言的是「发布出去的清单」，
 * `peerDependencies` 与 `engines.dsh` 是给 shipped 门禁读的数据。
 */

const repoRoot = new URL('../', import.meta.url)

function manifest(): {
  version: string
  engines?: { node?: string, dsh?: string }
  peerDependencies?: Record<string, string>
  devDependencies?: Record<string, string>
  dsh?: { client?: { inject?: string[] } }
} {
  return JSON.parse(readFileSync(fileURLToPath(new URL('package.json', repoRoot)), 'utf8'))
}

const DECLARED_RANGE = '>=0.3.0-rc.2 <0.4.0-0'
const DECLARED_ENGINES_DSH = '^0.3.0-rc.2'
const RUNNING_DSH = '0.3.0-rc.2'

/**
 * Pre-releases that have actually been published on the declared 0.3.0 tuple.
 * `>=0.3.0-rc.2` carries a prerelease comparator on the 0.3.0 tuple, so the
 * whole tuple (rc.2, rc.3, GA, …) is admitted under standard semver rules.
 */
const ADMITTED_PRERELEASES = ['0.3.0-rc.2']

/** Published, but outside the declared 0.3.0 line. */
const EXCLUDED_PRERELEASES = [
  '0.2.2-rc.5',
  '0.3.0-alpha.1',
  '0.3.0-rc.1',
  '0.4.0-rc.1',
]

/**
 * 已发布或将要发布、但 **npm 标准语义下**尚未开闸的下一个补丁号 rc。
 * 宿主门禁带 `{ includePrerelease: true }`，所以 `0.3.1-rc.1` 仍被
 * `>=0.3.0-rc.2 <0.4.0-0` 放行；npm/pnpm 装它时需要另开 0.3.1 分支。
 */
const UNGATED_PRERELEASES = ['0.3.1-rc.1', '0.3.9-rc.1']

/** pi-ai is a peer for the same reason but on its own version line. */
const PI_AI = '@earendil-works/pi-ai'
const PI_AI_RANGE = '^1.9.0'

function piAiRange(section: 'peerDependencies' | 'devDependencies'): string {
  const range = manifest()[section]?.[PI_AI]
  if (range === undefined) throw new Error(`${PI_AI} is not declared in ${section}`)
  return range
}

function dshPeers(section: 'peerDependencies' | 'devDependencies'): Array<[string, string]> {
  const deps = manifest()[section] ?? {}
  return Object.entries(deps).filter(
    ([name]) => name === '@deepseek-ai/dsh' || name.startsWith('@deepseek-ai/dsh-'),
  )
}

/** Answer "does this range admit this version" with the real node-semver. */
function satisfiesRange(version: string, range: string): boolean {
  return semver.satisfies(version, range)
}

function declaredRange(): string {
  const ranges = new Set(dshPeers('peerDependencies').map(([, range]) => range))
  if (ranges.size !== 1) {
    throw new Error(`dsh-* peers disagree on their range: ${JSON.stringify([...ranges])}`)
  }
  const only = [...ranges][0]
  if (only === undefined) throw new Error('no dsh-* peer dependency declared')
  return only
}

describe('declared DSH host line', () => {
  it('declares every dsh package the plugin actually imports', () => {
    const names = dshPeers('peerDependencies').map(([name]) => name)
    expect(names).toEqual(expect.arrayContaining([
      '@deepseek-ai/dsh-attachment',
      '@deepseek-ai/dsh-host-webserver',
      '@deepseek-ai/dsh-llm',
      '@deepseek-ai/dsh-llm-pi-ai',
    ]))
  })

  it('declares the dsh client packages the bundle injects', () => {
    const names = dshPeers('devDependencies').map(([name]) => name)
    expect(names).toEqual(expect.arrayContaining([
      '@deepseek-ai/dsh-client-locale',
      '@deepseek-ai/dsh-client-ui-renderer',
      '@deepseek-ai/dsh-client-ui-settings',
      '@deepseek-ai/dsh-client-ui-slots',
    ]))
    // 0.2.2-rc.3 起已删除的包：清单里不能再出现。
    expect(names).not.toContain('@deepseek-ai/dsh-client-ui-settings-plugins')
    expect(manifest().dsh?.client?.inject ?? []).not.toContain(
      '@deepseek-ai/dsh-client-ui-settings-plugins',
    )
  })

  it('all dsh-* peer ranges are identical and dev matches peer', () => {
    expect(declaredRange()).toBe(DECLARED_RANGE)
    const devRanges = new Set(dshPeers('devDependencies').map(([, range]) => range))
    expect([...devRanges]).toEqual([DECLARED_RANGE])
  })

  it('declares the running host through engines.dsh', () => {
    const engines = manifest().engines
    expect(engines?.dsh).toBe(DECLARED_ENGINES_DSH)
    expect(satisfiesRange(RUNNING_DSH, engines?.dsh ?? '')).toBe(true)
    expect(satisfiesRange('0.2.2-rc.5', engines?.dsh ?? '')).toBe(false)
  })

  it('the lower bound admits the running 0.3.0 line and its GA forms', () => {
    expect(satisfiesRange('0.3.0-rc.2', declaredRange())).toBe(true)
    expect(satisfiesRange('0.3.0', declaredRange())).toBe(true)
    expect(satisfiesRange('0.3.9', declaredRange())).toBe(true)
  })

  it('the upper bound really blocks the next line\'s prereleases', () => {
    expect(satisfiesRange('0.4.0-0', declaredRange())).toBe(false)
    expect(satisfiesRange('0.4.0-rc.1', declaredRange())).toBe(false)
    expect(satisfiesRange('0.4.0', declaredRange())).toBe(false)
    expect(satisfiesRange('1.0.0-rc.1', declaredRange())).toBe(false)
    // 0.3.x 线仍放行（当前 DSH 线是 0.3）。
    expect(satisfiesRange('0.3.0', declaredRange())).toBe(true)
  })

  it('admits every published prerelease on the current line (regression)', () => {
    for (const version of ADMITTED_PRERELEASES) {
      expect(
        satisfiesRange(version, declaredRange()),
        `${version} must be admitted by ${declaredRange()}`,
      ).toBe(true)
    }
  })

  it('keeps the deliberately excluded prereleases out', () => {
    for (const version of EXCLUDED_PRERELEASES) {
      expect(
        satisfiesRange(version, declaredRange()),
        `${version} must NOT be admitted by ${declaredRange()}`,
      ).toBe(false)
    }
  })

  it('does not silently admit the line above the declared ceiling', () => {
    expect(satisfiesRange('0.4.0-rc.1', declaredRange())).toBe(false)
    expect(satisfiesRange('1.0.0', declaredRange())).toBe(false)
  })

  it('host gate: the package.json range covers every 0.3.x rc (includePrerelease)', () => {
    // 宿主门禁不是标准语义：`dsh-app-boot` 的 `unmetRequirements` 调
    // `semver.satisfies(v, range, { includePrerelease: true })`。在这个语义下
    // `>=0.3.0-rc.2 <0.4.0-0` 覆盖整条 0.3.x 线。
    const hostAdmits = (v: string): boolean =>
      semver.satisfies(v, declaredRange(), { includePrerelease: true })

    for (const version of [
      '0.3.0-rc.2', '0.3.0-rc.3', '0.3.0', '0.3.1', '0.3.1-rc.1',
      '0.3.2-rc.1', '0.3.9-rc.99', '0.3.99',
    ]) {
      expect(hostAdmits(version), `host gate must admit ${version}`).toBe(true)
    }
  })

  it('host gate: the ceiling still bites on 0.4.x and above', () => {
    const hostAdmits = (v: string): boolean =>
      semver.satisfies(v, declaredRange(), { includePrerelease: true })
    // includePrerelease 放宽的是「预发布标签」，不是「主次版本」。
    expect(hostAdmits('0.4.0-0')).toBe(false)
    expect(hostAdmits('0.4.0-rc.1')).toBe(false)
    expect(hostAdmits('0.4.0')).toBe(false)
    expect(hostAdmits('1.0.0-rc.1')).toBe(false)
  })

  it('the two semver readings really differ — documented, not assumed', () => {
    const standard = (v: string): boolean => semver.satisfies(v, declaredRange())
    const host = (v: string): boolean =>
      semver.satisfies(v, declaredRange(), { includePrerelease: true })
    for (const version of UNGATED_PRERELEASES) {
      expect(standard(version), `${version}: npm must reject`).toBe(false)
      expect(host(version), `${version}: host gate must admit`).toBe(true)
    }
  })

  it('keeps the UNGATED prereleases out — each new rc needs a deliberate branch', () => {
    for (const version of UNGATED_PRERELEASES) {
      expect(
        satisfiesRange(version, declaredRange()),
        `${version} 目前没有分支覆盖（预期如此）；若要开闸请在 package.json 追加 || >=0.3.N-rc.1 <0.4.0-0 并更新 UNGATED_PRERELEASES`,
      ).toBe(false)
    }
  })
})

/**
 * pi-ai 的 peer 范围：另一条版本线，单独守。
 *
 * 0.3.0-rc.2 宿主把 pi-ai 升到 1.9.0（`dsh-llm-pi-ai` 的 dependencies 是
 * `^1.9.0`）。1.8 / 1.9 的目录与请求默认变化见宿主升级指南，但本插件是 Qoder
 * 自定义 provider，不依赖内置目录条目；仍按宿主同一条线声明 `^1.9.0`。
 */
describe('declared pi-ai line', () => {
  it('peer and dev declare the identical range', () => {
    expect(piAiRange('devDependencies')).toBe(piAiRange('peerDependencies'))
    expect(piAiRange('peerDependencies')).toBe(PI_AI_RANGE)
  })

  it('admits the 1.9 line the 0.3.0 host ships', () => {
    for (const version of ['1.9.0', '1.9.1', '1.99.0']) {
      expect(satisfiesRange(version, piAiRange('peerDependencies')), version).toBe(true)
    }
  })

  it('still blocks the previous major line and the next major', () => {
    // 1.3.0 / 1.8.0 是宿主 0.2.x 线用的版本，不在新声明范围内。
    for (const version of ['1.3.0', '1.8.0']) {
      expect(satisfiesRange(version, piAiRange('peerDependencies')), version).toBe(false)
    }
    expect(satisfiesRange('0.85.0', piAiRange('peerDependencies'))).toBe(false)
    for (const version of ['2.0.0', '2.0.0-rc.1', '2.1.0']) {
      expect(satisfiesRange(version, piAiRange('peerDependencies')), version).toBe(false)
    }
  })

  it('does not promise prerelease 1.x builds whose context contract is unverified', () => {
    for (const version of ['1.9.1-beta.1', '1.10.0-rc.1', '1.9.0-rc.1']) {
      expect(satisfiesRange(version, piAiRange('peerDependencies')), version).toBe(false)
    }
  })
})
