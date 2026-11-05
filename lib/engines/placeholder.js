'use strict'

// 什么算一个占位符：一条词法，写在这一处，四个展开点共用（lib/engines/launchPlan.js、
// lib/engines/checkpoints.js、lib/engines/profile/models.js、lib/engines/host.py）。
// 认哪些名字是各层自己的事：runtime.args 用一张表、下模型命令用另一张表、host.py 另外认
// {engine_python}，三张表不该绑在一起改。但「一对花括号算不算占位符」只有一条词法：
// 字符集一窄，{model_1}、{s2-pro} 这类写法连匹配都匹配不上，于是一个字面量原样送到引擎的
// 命令行上，表现是引擎报一句某个路径不存在，没有任何一步说这是名片写错了。
// 词法收到一起之后，成对的花括号都走到展开这一步，认不出的名字一律当场报错。
const PLACEHOLDER_TOKEN_RE = /\{([^{}]+)\}/g

module.exports = { PLACEHOLDER_TOKEN_RE }
