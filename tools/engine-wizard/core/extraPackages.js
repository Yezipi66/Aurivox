'use strict'

// 第 2 步「额外安装的包」：人填包名，版本选填。平台把它拼成一条 uv pip install 追加在装依赖之后。
//
// 包名写错不拦：装不上是 uv 说的，那句话比平台猜的准，原样带回界面。
// 只拦一种：填进来的东西会被当成 uv 的开关或文件路径（以 - 开头、带空格、带路径分隔符）。
//   那已经不是「包名」，拼进 argv 会改掉整条命令的意思。

// PEP 508 的包名，可带 [extras]。
const NAME_RE = /^[A-Za-z0-9](?:[A-Za-z0-9._-]*[A-Za-z0-9])?(?:\[[A-Za-z0-9._,-]+\])?$/
// 只写版本号 ⇒ 按 == 钉死。
const BARE_VERSION_RE = /^[0-9][A-Za-z0-9.+!*]*(?:-[A-Za-z0-9.+!*]+)*$/
// 写了比较符 ⇒ 原样拼上；可写多段，逗号隔开。
const CLAUSE_RE = /^(?:===|==|>=|<=|~=|!=|>|<)[0-9A-Za-z.+!*]+(?:-[A-Za-z0-9.+!*]+)*$/

/**
 * @param {Array<{name?:string, version?:string}>} list
 * @returns {{specs:string[], names:string[], rejected:Array<{name:string, version:string, why:string, whyZh:string}>}}
 */
function normalizeExtraPackages (list) {
  const specs = []
  const names = []
  const rejected = []
  const seen = new Set()
  for (const raw of Array.isArray(list) ? list : []) {
    const name = String((raw && raw.name) || '').trim()
    // 逗号与比较符两侧的空格去掉（>= 1.2, < 2 也认）；别处还剩空格就不是一个版本。
    const version = String((raw && raw.version) || '').trim()
      .replace(/\s*,\s*/g, ',').replace(/(===|==|>=|<=|~=|!=|>|<)\s+/g, '$1')
    if (!name) continue
    if (!NAME_RE.test(name)) {
      rejected.push({ name, version,
        why: `"${name}" is not a package name (letters, digits, . _ - and optional [extras]).`,
        whyZh: `「${name}」不是包名（只认字母、数字、. _ - 和可选的 [extras]）。` })
      continue
    }
    let spec = name
    if (version) {
      if (BARE_VERSION_RE.test(version)) spec = `${name}==${version}`
      else if (version.split(',').every((c) => CLAUSE_RE.test(c))) spec = name + version
      else {
        rejected.push({ name, version,
          why: `"${version}" is not a version (write 1.2.3, or a clause such as >=1.2,<2).`,
          whyZh: `「${version}」不是版本（写 1.2.3，或 >=1.2,<2 这种写法）。` })
        continue
      }
    }
    const key = name.replace(/\[.*$/, '').toLowerCase().replace(/[-_.]+/g, '-')
    if (seen.has(key)) continue
    seen.add(key)
    specs.push(spec)
    names.push(name.replace(/\[.*$/, ''))
  }
  return { specs, names, rejected }
}

module.exports = { normalizeExtraPackages }
