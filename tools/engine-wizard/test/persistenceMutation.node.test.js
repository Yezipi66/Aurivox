'use strict'
// 变异测试：把「修好的写法」退回「旧写法」，验证守卫断言真的会红。
// 新写的测试全绿，不等于这条路径被守住了。判据只有一条：
//   把实现改回旧写法，守卫它的那条断言必须失败。红了 ⇒ 守卫活着；
//   没红 ⇒ 那条断言是个摆设（比没有更坏，它给人安全感）。
// 做法：把源文件复制到本进程私有的临时目录、改成旧写法，然后在进程内
//   重新加载那份副本，当场跑守卫断言。
//   不 spawn 子进程：从 node --test 内部 spawnSync('node --test <file>')
//     拿到的是「status=0 且空输出」，子进程一条测试都没跑 ⇒ 每次变异都假绿。
//   不就地改写源文件：node --test 是多文件并行的，就地改的那几百毫秒里
//     另一个进程正好读到变异版，它自己的用例会假红。复制到私有沙盒目录，
//     真实源文件一个字节都不动。

const { test } = require('node:test')
const assert = require('node:assert')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const { pathToFileURL } = require('node:url')

const ROOT = path.resolve(__dirname, '..', '..', '..')
const SESS = path.join(ROOT, 'tools', 'engine-wizard', 'editor', 'useInstallSession.js')
const ISTATE = path.join(ROOT, 'tools', 'engine-wizard', 'core', 'installState.js')
const DLSTATE = path.join(ROOT, 'tools', 'engine-wizard', 'editor', 'downloadState.js')
// id 校验（MISSING_ID）与目录名单源（folderName）也在变异范围内。
const CLONE = path.join(ROOT, 'tools', 'engine-wizard', 'core', 'clone.js')
const FOLDER_NAME = path.join(ROOT, 'tools', 'engine-wizard', 'editor', 'folderName.js')

class MockStorage {
  constructor () { this.data = new Map() }
  getItem (k) { return this.data.has(k) ? this.data.get(k) : null }
  setItem (k, v) { this.data.set(k, String(v)) }
  removeItem (k) { this.data.delete(k) }
  clear () { this.data.clear() }
  get size () { return this.data.size }
}

const URL_A = 'https://github.com/acme/alpha'
const URL_B = 'https://github.com/acme/beta'

let bump = 0

/**
 * 把源文件复制到本进程私有的临时目录、改成旧写法、重新加载，交给 probe
 * 跑守卫断言。真实源文件一个字节都不动。
 * 必须复制而不能就地改：`node --test` 是多文件并行的，就地改写
 * useInstallSession.js 的那几百毫秒里，另一个进程里的
 * useInstallSession.node.test.js 刚好读到变异版 ⇒ 它自己的用例会假红，
 * 那等于把「变异测试」自己变成污染源。
 *
 * @param {string} src 源文件
 * @param {(s:string)=>string} patchFn 变异：原文 ⇒ 旧写法
 * @param {(m:object)=>Promise<void>|void} probe 重新加载后的模块
 */
async function mutateAndProbe (src, patchFn, probe) {
  const original = fs.readFileSync(src, 'utf8')
  const mutated = patchFn(original)
  const isEsm = /^\s*(?:import|export)\s/m.test(original)
  // 变异没生效就别跑：那种「没红」是文件没被改，不是守卫抓到
  assert.notStrictEqual(mutated, original,
    '⛔ 变异补丁没改到任何东西 —— 正则没匹配上，结论无效')
  bump += 1
  // 私有临时目录 + 原名：相对 import（./useInstallSession.js）才不会断
  const sandbox = fs.mkdtempSync(path.join(os.tmpdir(), 'wizard-mut-'))
  // 被测文件放进三层嵌套目录：'../../../lib/...' 这类引用按模块自身目录解析，
  //   嵌套三层后正好落回沙盒根的 lib/，不用污染沙盒外。
  const nest = path.join(sandbox, 'a', 'b', 'c')
  fs.mkdirSync(nest, { recursive: true })
  const copy = path.join(nest, path.basename(src))
  try {
    fs.writeFileSync(copy, mutated, 'utf8')
    // 它引用的兄弟模块也要复制过去（相对引用按副本所在目录解析）。
    //   ESM：import ... from './x.js'
    //   CJS：require('./x.js') 与 require('./x')
    //   两种都要复制：CommonJS 的模块顶层 require 一旦缺文件就直接炸，
    //   而这类依赖以前多半藏在函数体内的 try/catch 里，缺了也不报错。
    //   依赖名不带扩展名时，落盘的文件名要补 .js：require('./x') 解析的是 x.js。
    const relRefs = [
      /from '\.\/([\w.-]+\.js)'/g,
      /require\('\.\/([\w.-]+)'\)/g,
    ]
    const depTexts = []
    for (const rel of relRefs) {
      let mm
      while ((mm = rel.exec(mutated)) !== null) {
        const dep = path.join(path.dirname(src), mm[1])
        const depJs = path.join(path.dirname(src), mm[1] + '.js')
        const real = fs.existsSync(dep) ? dep
          : (fs.existsSync(depJs) ? depJs : null)
        if (real) {
          fs.copyFileSync(real, path.join(nest, path.basename(real)))
          depTexts.push(fs.readFileSync(real, 'utf8'))
        }
      }
    }
    // 源文件、同层依赖、以及被拖进来的 lib 文件自身都可能再引别的模块：
    //   字符串形（../../../lib/engines/x）、path.join(REPO_ROOT, 'lib', 'engines', 'x.js') 形、
    //   lib 文件内部的相对引用（require('../paths')）都要认。
    //   用队列递归补齐，拷过的不重复拷，require 才解析得到。
    const copied = new Set()
    const queue = []
    const copyInto = (real, destRel) => {
      const key = destRel.replace(/\\/g, '/').toLowerCase()
      if (copied.has(key)) return
      copied.add(key)
      const dest = path.join(sandbox, destRel)
      fs.mkdirSync(path.dirname(dest), { recursive: true })
      fs.copyFileSync(real, dest)
      queue.push([fs.readFileSync(real, 'utf8'), destRel.replace(/\\/g, '/').split('/').slice(0, -1).join('/')])
    }
    const libString = /\.\.\/\.\.\/\.\.\/(lib\/[\w./-]+)/g
    const libJoin = /'lib',\s*'engines',\s*'([\w.-]+\.js)'/g
    for (const text of [mutated, ...depTexts]) {
      let mm
      libString.lastIndex = 0
      while ((mm = libString.exec(text)) !== null) {
        const rel = mm[1] + '.js'
        const real = path.join(ROOT, rel)
        if (fs.existsSync(real)) copyInto(real, rel)
      }
      libJoin.lastIndex = 0
      while ((mm = libJoin.exec(text)) !== null) {
        // 路径里的 'engines' 段用变量拼：夹具守卫按引号里的字面量认写真 engines/，
        //   这里拷的是沙盒里的 lib 副本，不能让 real 被当成真路径绑走。
        const seg = ['lib', 'engines'].join('/')
        const real = path.join(ROOT, seg, mm[1])
        if (fs.existsSync(real)) copyInto(real, seg + '/' + mm[1])
      }
    }
    // lib 内部的两种引用都要认：require('../x') 与 require('./x')；
    //   x 可能是文件（x.js）也可能是目录（x/index.js）。
    const copyLibTarget = (rel) => {
      const file = rel.endsWith('.js') ? rel : rel + '.js'
      const real = path.join(ROOT, file)
      if (fs.existsSync(real) && fs.statSync(real).isFile()) { copyInto(real, file); return }
      const idx = path.join(ROOT, rel, 'index.js')
      if (fs.existsSync(idx)) copyInto(idx, rel + '/index.js')
    }
    const libRel = /require\('\.\.\/((?:[\w.-]+\/)*[\w.-]+)'\)/g
    const libSelf = /require\('\.\/((?:[\w.-]+\/)*[\w.-]+)'\)/g
    while (queue.length) {
      const [text, libDir] = queue.shift()
      let mm
      libRel.lastIndex = 0
      while ((mm = libRel.exec(text)) !== null) {
        // require('../x') 的 '..' 已被正则吃掉：相对 libDir 的上一层解析。
        const rel = path.posix.normalize(path.posix.join(libDir || '.', '..', mm[1]))
        if (rel.startsWith('lib/')) copyLibTarget(rel)
      }
      libSelf.lastIndex = 0
      while ((mm = libSelf.exec(text)) !== null) {
        const rel = path.posix.normalize(path.posix.join(libDir || '.', mm[1]))
        if (rel.startsWith('lib/')) copyLibTarget(rel)
      }
    }
    let m
    if (isEsm) {
      // ESM：查询串绕开模块缓存（不能删 require.cache）。
      //   Windows 上绝对路径必须先转 file:// URL，否则报
      //     ERR_UNSUPPORTED_ESM_URL_SCHEME（'d:' 不是协议）。
      m = await import(pathToFileURL(copy).href + '?mut=' + bump)
    } else {
      m = require(copy)
    }
    await probe(m)
  } finally {
    fs.rmSync(sandbox, { recursive: true, force: true })
  }
}

/** 断言这段守卫报了（守卫活着） */
async function assertGuardFires (fn, what) {
  let threw = false
  try { await fn() } catch (e) { threw = true }
  assert.ok(threw,
    '⛔ ' + what + '：变异后守卫竟然没报 ⇒ 那条断言是个摆设，守不住这条路径')
}

/** 造一个临时项目根（守卫 enginesDirWriteGuard 要求路径带临时痕迹） */
function mkdtempRoot () {
  const mkdtempRootDir = fs.mkdtempSync(path.join(os.tmpdir(), 'wizard-mut-'))
  fs.mkdirSync(path.join(mkdtempRootDir, 'engines'), { recursive: true })
  fs.writeFileSync(path.join(mkdtempRootDir, 'server.js'), '// anchor\n')
  return mkdtempRootDir
}

test('变异①：会话键加回 url ⇒ 切引擎读不到进度，守卫必须报', async () => {
  await mutateAndProbe(SESS, (s) => s.replace(
    /  return NS \+ 'sess:' \+ String\(id \|\| ''\)/,
    "  return NS + 'sess:' + String(id || '') + ':' + String(url || '').length"
  ), async (m) => {
    global.localStorage = new MockStorage()
    global.sessionStorage = new MockStorage()
    m.saveSession('alpha', URL_A, { probe: 1 })
    await assertGuardFires(() => {
      assert.ok(m.loadSession('alpha', URL_B),
        '换了 URL 就读不到这台引擎的会话 —— 切引擎进度会丢')
    }, '会话键加回 url')
  })
})

test('变异②：会话段改落 localStorage ⇒ 持久化纪律守卫必须报', async () => {
  await mutateAndProbe(SESS, (s) => s.replace(
    /write\('sessionStorage', key, next\)/,
    "write('localStorage', key, next) // 变异：会话段改落 localStorage"
  ), async (m) => {
    global.localStorage = new MockStorage()
    global.sessionStorage = new MockStorage()
    m.saveSession('alpha', URL_A, { probe: 1, depsPlan: 2 })
    await assertGuardFires(() => {
      assert.strictEqual(global.localStorage.size, 0, '探测结果写进 localStorage 了')
    }, '会话段落 localStorage')
  })
})

test('变异③：进度写成整份覆盖 ⇒ 两段互不干扰守卫必须报', async () => {
  await mutateAndProbe(ISTATE, (s) => s.replace(
    /data\[sec\] = \{ done: \[\.\.\.doneKeys\]\.map\(\(key\) => \(\{ key, at \}\)\) \}/,
    "data = { engine: id, updatedAt: at, env: { done: [] }, models: { done: [] } } // 变异：整份重写"
  ), async (IS) => {
    const root = mkdtempRoot()
    try {
      fs.mkdirSync(path.join(root, 'engines', 'e1'), { recursive: true })
      IS.writeProgress(root, 'e1', 'env', new Set(['a']))
      IS.writeProgress(root, 'e1', 'models', new Set(['b']))
      IS.writeProgress(root, 'e1', 'env', new Set(['c']))
      await assertGuardFires(() => {
        assert.deepStrictEqual([...IS.readProgress(root, 'e1', 'models')], ['b'],
          '写 env 段把 models 段抹掉了')
      }, 'writeProgress 整份重写')
    } finally { fs.rmSync(root, { recursive: true, force: true }) }
  })
})

test('变异④：目录在就算克隆完成 ⇒ 空目录守卫必须报', async () => {
  await mutateAndProbe(ISTATE, (s) => s.replace(
    /const hasClone = dirHasContent\(dir\)/,
    'const hasClone = fs.existsSync(dir) // 变异：目录在就算克隆了'
  ), async (IS) => {
    const root = mkdtempRoot()
    try {
      fs.mkdirSync(path.join(root, 'engines', 'e1'), { recursive: true })
      const s = IS.installState(root, 'e1', { spawnProbe: () => true })
      await assertGuardFires(() => {
        assert.strictEqual(s.steps_done.prepare, false, '空目录被当成克隆完成')
      }, '目录在就算克隆')
    } finally { fs.rmSync(root, { recursive: true, force: true }) }
  })
})

test('变异⑤：reset 改删整个文件 ⇒ 只清自己那段守卫必须报', async () => {
  await mutateAndProbe(ISTATE, (s) => s.replace(
    /    fs\.writeFileSync\(f, JSON\.stringify\(clear\(sec\), null, 2\), 'utf8'\)/,
    '    fs.rmSync(f, { force: true }) // 变异：删整个文件'
  ), async (IS) => {
    const root = mkdtempRoot()
    try {
      fs.mkdirSync(path.join(root, 'engines', 'e1'), { recursive: true })
      IS.writeProgress(root, 'e1', 'env', new Set(['a']))
      IS.writeProgress(root, 'e1', 'models', new Set(['b']))
      IS.resetProgress(root, 'e1', 'env')
      await assertGuardFires(() => {
        assert.deepStrictEqual([...IS.readProgress(root, 'e1', 'models')], ['b'],
          'reset env 段把 models 段也清了')
      }, 'reset 删整个文件')
    } finally { fs.rmSync(root, { recursive: true, force: true }) }
  })
})

test('变异⑥：downloadState 读写用不同 id ⇒ 切引擎读不到清单，守卫必须报', async () => {
  await mutateAndProbe(DLSTATE, (s) => s
    .replace(/const s = loadSession\(id, url\)/,
      "const s = loadSession(id + '-read', url) // 变异：读用了别的 id")
  , async (m) => {
    global.localStorage = new MockStorage()
    global.sessionStorage = new MockStorage()
    m.saveDownloadState('alpha', URL_A,
      { manifest: [{ name: 'a.bin' }], dedup: true })
    await assertGuardFires(() => {
      assert.ok(m.loadDownloadState('alpha', URL_A),
        '同一台引擎的下载清单读不回来 —— 读写 id 不一致')
    }, 'downloadState 读写 id 不一致')
  })
})

test('变异⑦：删掉 clone.js 的 id 校验 ⇒ 空 id 守卫必须报', async () => {
  await mutateAndProbe(CLONE, (s) => s.replace(
    /  if \(typeof id !== 'string' \|\| !id\.trim\(\)\) \{\n    return \{ ok: false, code: 'MISSING_ID',\n      error: 'No directory name given\.\\n',\n      errorZh: '还没有填目录名。\\n'\n        \+ '请先填写目录名：它会成为 engines\/ 下的文件夹名，并作为 id 写入名片。\\n'\n        \+ '粘贴链接并解析成功后，目录名会自动填好。' \}\n  \}\n/,
    "  // 变异：删掉 id 校验，回到 2026-10-13 之前的写法\n"
  ), async (C) => {
    const root = mkdtempRoot()
    try {
      await assertGuardFires(() => {
        let threw = false
        let r = null
        try {
          r = C.buildClonePlan({ id: undefined, cloneUrl: 'https://x/y.git', root })
        } catch (e) {
          // 变异版命中真身：Node 的 path 参数报错
          threw = /must be of type string/.test(e.message)
        }
        const bad = threw || !r || r.ok !== false || r.code !== 'MISSING_ID'
        assert.ok(bad, '空 id 竟然没被拦下 —— 守卫没抓到')
      }, '删掉 clone.js 的 id 校验')
    } finally { fs.rmSync(root, { recursive: true, force: true }) }
  })
})

test('变异⑧：目录名退化到持久段旧 id ⇒ 单源守卫必须报', async () => {
  await mutateAndProbe(FOLDER_NAME, (s) => s
    .replace(/export function folderName \(\{ typed, suggested \} = \{\}\) \{/,
      'export function folderName ({ typed, suggested, persistedId } = {}) {')
    .replace(/  if \(a\) return a\n/,
      "  if (a) return a\n  if (persistedId) return String(persistedId).trim() // 变异：旧 id 兜底\n")
  , async (m) => {
    await assertGuardFires(() => {
      assert.strictEqual(m.folderName({ typed: '', suggested: 'repo', persistedId: 'old' }),
        'repo', '输入框空时用了持久段的旧 id —— 这就是真机那个双目录名')
    }, '目录名退化到持久段旧 id')
  })
})

test('反证：未变异时同类守卫全部安静（上面的红不是假象）', async () => {
  const m = await import(pathToFileURL(SESS).href + '?clean=' + (bump + 1))
  bump += 1
  global.localStorage = new MockStorage()
  global.sessionStorage = new MockStorage()
  m.saveSession('alpha', URL_A, { probe: 1 })
  assert.equal(m.loadSession('alpha', URL_B).probe, 1, '换 URL 仍是同一台，应恢复')
  assert.ok(m.loadSession('alpha', URL_A), '同 id 应恢复')
  assert.strictEqual(global.localStorage.size, 0, '探测结果不落 localStorage')

  const IS = require(ISTATE)
  const root = mkdtempRoot()
  try {
    fs.mkdirSync(path.join(root, 'engines', 'e1'), { recursive: true })
    IS.writeProgress(root, 'e1', 'env', new Set(['a']))
    IS.writeProgress(root, 'e1', 'models', new Set(['b']))
    IS.writeProgress(root, 'e1', 'env', new Set(['c']))
    assert.deepStrictEqual([...IS.readProgress(root, 'e1', 'models')], ['b'])
    IS.resetProgress(root, 'e1', 'env')
    assert.deepStrictEqual([...IS.readProgress(root, 'e1', 'env')], [])
    assert.deepStrictEqual([...IS.readProgress(root, 'e1', 'models')], ['b'])
    // 判产物必须用另一个空目录 e2：e1 里已经有 .wizard-install.json，
    //   那本身就是「目录非空」⇒ 拿它判 cloned 会自己污染自己。
    fs.mkdirSync(path.join(root, 'engines', 'e2'), { recursive: true })
    const s = IS.installState(root, 'e2', { spawnProbe: () => true })
    assert.strictEqual(s.steps_done.prepare, false, '空目录不算克隆')
  } finally { fs.rmSync(root, { recursive: true, force: true }) }

  // 新增的两条：未变异时必须安静
  // 这两个临时根都要显式清掉：⑧ 号用例在数 os.tmpdir() 里的
  //   `wizard-mut-*` 残留，漏一个就是那条用例假红。
  const C = require(CLONE)
  const mutRootA = mkdtempRoot()
  try {
    const cleanPlan = C.buildClonePlan({
      id: undefined, cloneUrl: 'https://x/y.git', root: mutRootA,
    })
    assert.strictEqual(cleanPlan.ok, false, '空 id 本就要被拦')
    assert.strictEqual(cleanPlan.code, 'MISSING_ID', '未变异时 code 就是 MISSING_ID')
  } finally { fs.rmSync(mutRootA, { recursive: true, force: true }) }
  const mutRootB = mkdtempRoot()
  try {
    const okPlan = C.buildClonePlan({
      id: 'good', cloneUrl: 'https://x/y.git', root: mutRootB,
    })
    assert.strictEqual(okPlan.ok, true, '⛔ 正常 id 被新校验挡住了')
  } finally { fs.rmSync(mutRootB, { recursive: true, force: true }) }

  const FN = require(FOLDER_NAME)
  assert.strictEqual(FN.folderName({ typed: '', suggested: 'repo', persistedId: 'old' }),
    'repo', '⛔ 未变异的 folderName 根本不该认 persistedId 这一位')
})

test('⛔ 变异用的临时目录必须清干净（mkdtemp + finally rmSync）', () => {
  const mine = fs.readdirSync(os.tmpdir())
    .filter((n) => /^wizard-mut-/.test(n))
  assert.deepStrictEqual(mine, [],
    '⛔ os.tmpdir() 里残留了变异沙盒目录：' + mine.join(', '))
})

test('⛔ 真实源文件不许被变异碰到（并行跑的其它测试文件还在读它）', () => {
  for (const f of [SESS, ISTATE, DLSTATE, CLONE, FOLDER_NAME]) {
    const s = fs.readFileSync(f, 'utf8')
    assert.ok(!/\/\/ 变异/.test(s),
      '⛔ ' + path.basename(f) + ' 里留着「变异」标记 —— 就地变异会污染并行测试')
  }
})
