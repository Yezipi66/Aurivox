# 引擎接入契约（v3 草案）

> **状态：草案。** 这份文件是 2026-09-04 重写的，替代已删除的
> `ENGINE_CONTRACT.md`（3080 行，随「契约退休」在 `c3f0ae8` 删除）。
>
> ⛔ **它不是规范，是「已实现行为的说明书」。** 每一条都标了证据来源：
> `[实测]` = 在开发机上跑出来的；`[读码]` = 从代码读的，**未实机验证**。
> 这不是谦虚 —— 本项目最贵的 bug 全部是「以为跑过了」和「真的跑过」的差。
>
> **要动手接引擎，看 [`../engines/_TEMPLATE/README.md`](../engines/_TEMPLATE/README.md)**
> （那是操作手册）。本文件回答「为什么是这样」。

---

## §0 一句话

**`engines/<id>/manifest.json` 是唯一权威。平台只验不建。**

加一个引擎 = 一个目录 + 一张名片。`lib/` / `server.js` / `web/` **一个字不改**。

### 这个承诺今天兑现了吗

| 部分 | 状态 | 证据 |
|---|---|---|
| **推理链** | ✅ 兑现 | [实测] `fakeEngine.node.test.js` 用一台参数叫 `wobble`/`flavour`/`goose_count` 的假引擎走完整条链路；`synthesisService.params.node.test.js` 与 `adapter.generate.node.test.js` 用参数名与 GSV 无关的假引擎分别走 `/api/generate` 与 Flow 引擎节点 |
| **训练链** | ⛔ **没兑现** | [实测] `lib/training/pipelineIdentity.js:62` 写死 `TRAINING_ENGINE_ID='gpt-sovits'`，位名 `gpt`/`sovits` 是 GSV 方言 |

⚠️ 报「兼容全部 TTS」时这句话必须一起说：**推理侧是真的，训练侧不是。**

---

## §1 平台的立场：只验不建

Owner 2026-08-24 拍板：「我只维护 GPT-SoVITS 兼容这一套，其他一概不负责」。

所以 `lib/engines/envCheck.js` 里**没有一行装包/建 venv 的代码**，将来也不该有。
它只回答一个问题：名片说的那个解释器/脚本/模块/类/方法，**在不在**。

不在 = 这台引擎没装。**平台不代劳，也不背书。**

同理 `lib/engines/checkpoints.js` 只回答「在哪 / 在不在 / 缺哪几个」，
缺的时候**把名片自己写的那条取回命令填好占位符原样打印出来**，自己不下载。

理由不是懒：下模型要联网、要几个 GB、有的还要先去网站点同意，
把它塞进「装源码」这一步，失败之后没人说得清是哪一半没成。

---

## §2 平台词表（加引擎不加词）

`lib/engines/payload.js` 固定这 10 个词。**加引擎只是给它们换一个说法。**

```
必发（哪怕值是空字符串）  text / text_lang / reference_audio / reference_text / reference_lang
空值不发                aux_reference_audio / speed / seed / media_type / streaming
```

⚠️ CORE / OPTIONAL 的区别是**空值含义不同**，不是风格。搬家前
`buildTtsPayload` 的头五行就是无条件写死这五个键的，其中 `prompt_text`
在没有参考文本时就是 `""` 而且确实发了出去。照 OPTIONAL 的规矩丢掉它，
请求体会少一个键 —— **那是改行为**。

翻译靠名片的 `maps`。**没映射的词 = 这台引擎没这个概念，不发。**
不发不等于丢弃：把 `text_lang` 发给一台没有语言概念的引擎，
好一点的当场 400，差一点的静默忽略 —— 后者正是要消灭的那类失败。

---

## §3 一份声明，全部派生

`lib/engines/parameterDeclaration.js`。名片只写 `parameters[]`，
平台派生出五份视图：

```
parameters[]  ──▶  param_keys          全部参数名
                ├▶  payload_keys       调用期白名单（phase=call 的）
                ├▶  params.load_time   加载期白名单（phase=load 的）
                ├▶  params.call_time   调用期白名单
                └▶  params.schema      界面那份格子定义
```

⛔ 新旧字段并存**当场报错**（`ENGINE_MANIFEST_INVALID_VALUE`）——
两份会漂移的事实，本项目已经为此付过学费。

**同一个名字不能既是加载期又是调用期** —— 那两道 400 会互相打架，
而且没人说得清改了它到底要不要重启。

### `input.text` 这条路今天走不通 ⬜ [实测]

`deriveTextBinding()` 实现了「用 `input.text.parameter` 代替 `maps.text`」，
但它的实现是 `{ ...manifest, maps: { text: parameter } }` ——
**`maps` 被整体替换成只有 `text` 一个键**。

⇒ 它只能表达「这台引擎只有一个输入概念」。
⇒ GSV 有 10 个映射、IndexTTS2 有 4 个，**两台真引擎都无法用 `input` 表达**。

⚠️ 要么扩 `input` 语法（让其余词有地方放），要么承认它是个死胡同。
**今天两台都还在用旧 `maps`，这是有原因的，不是遗漏。**

### 参数草稿生成器（A1）[实测]

`tools/scaffold-params.cjs` + `lib/engines/reflect_params.py`。

在**引擎自己的解释器**里反射 `__init__` 和目标方法的签名，生成
`parameters[]` 草稿。⭐ 与 `envCheck.js` 同一个纪律：跑在引擎的 venv 里，
因为平台的 Python 里没有 torch、也没有任何一台引擎的模块。

**实测质量**（拿 IndexTTS2 当标准答案——那 14 条 `parameters[]` 是人手写的）：

| 指标 | 结果 |
|---|---|
| 真参数漏掉 | **0** |
| 误排除 | **0** |
| 类型一致 | **13 / 14** |
| 唯一分歧 | `emo_audio_prompt`：真人写 `select` + `source:"audio"`，生成器给 `text` |

⚠ 那唯一一处**不是缺陷，是人工判断** —— 「这个参数该是音频选择器还是文本框」
取决于引擎怎么用它，反射不出来。

#### 三条设计线（都写在代码注释里）

1. **默认值为 `None` 时用参数名给建议，但标 `_needs_review`。**
   ⭐ 这条是被实测逼出来的：IndexTTS2 的 14 个真参数里 **4 个默认值是 None**
   （`use_cuda_kernel` / `emo_audio_prompt` / `emo_vector` / `emo_text`），
   人是按**名字的语义**定的类型。只看默认值会把这 4 个全漏掉，
   而漏掉的表现是「界面上少了一个真实存在的旋钮」，**没有任何报错**。
   但名字是**弱证据**，所以建议给出、**决定由人下**。

2. **路径类参数必须排除。** `cfg_path` / `model_dir` / `aux_paths` 做成界面格子，
   用户改了 ⇒ 加载的不是那份权重 ⇒ **声音是别人的，且不报错**。
   ⛔ 判据用**显式名单**（`EXCLUDE`）而不是「名字像不像路径」的启发式 ——
   启发式猜错不报错，而名单可以逐条审阅。
   ⚠ 这条名单被测试逼着收窄过一次：初版把 `prompt_path_ratio` 也排了，
   而它是一个正常的数值旋钮。**误排与漏排同样有害。**

3. **生成的是草稿，不是成品。** `min` / `max` / `choices` / 中英文 `label` /
   `help` / `only_when` 反射都拿不到，每条都留 `REPLACE_ME` 提醒人填。

⭐ 变异测试 5 条，全部被测试抓住（`needs_review` 标反 / 排除名单失效 /
bool 掉进 number / 名字线索不发建议 / `_already_in_manifest` 静默失效）。

#### ⚠ 未实现但已实测的相邻路线：`--help` 解析 [实测 · Owner 指示暂缓]

Owner 2026-09-29 提出「解析上游 `--help` 自动填字段」。**实测两台真引擎，
结论是「互补，不是替代」**：

| | 反射 | `--help` |
|---|---|---|
| 默认值 / 必填 / Python 参数名 | ✅ | ❌ |
| **参数说明文本** | ❌ | ✅ |
| **维度**（IndexTTS2: "8-dimensional emotion vector"） | ❌ | ✅ |
| **语义别名**（`--emotion-weight` → `emo_alpha`） | ❌ | ✅ |
| **互斥组**（`--fp16\|--no-fp16` ⇒ `boolean_optional` 的证据） | ❌ | ✅ |
| **覆盖 GSV** | ✅ | ❌ **完全失效** |

**GSV 的 `infer_server.py --help` 只有 3 个服务启动参数，推理参数一个都没有**
——它们走 HTTP request body，不在 argparse 里。

⇒ 两条硬结论（将来做的时候别再测一遍）：
1. **`--help` 方案必须能回落到反射**，不能只做 `--help`。
2. **反射仍必须是主路** —— 它是唯一覆盖全部引擎的那条。

⚠ **起引擎解释器时必须洗 `sys.path`**：实测起 GSV 的解释器，Hermes 注入的
numpy 覆盖了项目 venv 的，报 `ModuleNotFoundError: numpy._core._multiarray_umath`。
`reflect_params.py` 的 `_scrub_sys_path()` 拦住了这一条。

---

## §4 顶层键白名单

`lib/engines/profile.js:294`，**23 个键**，多一个当场抛。

判据：`{"max_char": 1}`（少个 s）必须报错。静默忽略它 = 作者调了一个
不存在的旋钮而毫无察觉。报错还带 Levenshtein 猜「是不是想写 `max_chars`」。

⚠️ **故意没有「已退休顶层键」表。** 两条规矩在这里真打架：
「退休路说老名片照装」vs「A1 归零说那个词一个字都不许再出现」。
今天按 **A1 优先**处理 —— 老名片写着退休键 ⇒ **装不上**，
但报错会指名道姓告诉你删哪一行。代价是作者不知道那个键曾经是什么意思。

---

## §5 调用契约

`call` 段回答「怎么调这台引擎」。**通用宿主 `lib/engines/host.py` 靠它反射调用，
不 import 任何改写版。**

两种形态，**键表各自一张**（写错形态的键当场报错，不静默忽略）：

| kind | 键 | 驻留 |
|---|---|---|
| `python` | `module` + `class` + `init_args` + `method` + `bind` | ✅ 进程活着模型在 |
| `cli` | `argv` + `args` + `bind` | ⛔ 每次请求一个新进程，`/health` 诚实报 `resident: false` |

`bind` 四个槽位：`text` / `ref_audio` / `ref_text` / `output_path`。
硬性必填的只剩 `output_path`（只在 `call.returns` 是 `file` 时要：宿主拿不到去处，文件必丢）；
`text` 可以不给，有的引擎不读正文。`ref_audio` 不再是硬拒项（2026-11-30 口径）：
名片声明了 `requires_reference_audio` 却没绑槽位时照样放行，合成响应的 `platform_warnings` 里
如实说「本次未携带参考音频」，引擎输出随结果透传。引擎真的不用参考音频时仍写
`capabilities.requires_reference_audio: false`，那条警告随之不出。
⚠️ **两种形态里写的东西不同**：
`python` 填上游方法参数名，`cli` 填命令行开关（`--text`）。
不检查的话，cli 形态里写 `spk_audio_prompt` 会变成一个孤零零的位置参数。

**每格填什么**：只填「开关名」或「参数名」，不填值、不填空格、不带等号。
判据只有一条：cli 形态必须以 `-` 开头，python 形态不带横线。

| 格 | cli 形态填 | python 形态填 | 什么时候不填 |
|---|---|---|---|
| `text` | 收文本的开关，如 `--text` | 方法形参名，如 `tts_text` | 文本走标准输入（`call.text_via: "stdin"`），或它是位置参数（`argv` 里写 `{text}`） |
| `ref_audio` | 收参考音频的开关，如 `--reference-audio` | 如 `prompt_wav` | 引擎不用参考音频（`requires_reference_audio: false`），或位置参数（`{ref_audio}`） |
| `ref_text` | 收参考音频原文的开关，如 `--prompt-text` | 如 `prompt_text` | 一直可选：认不出就留空，前端那一格让人拖 |
| `output_path` | 收输出路径的开关，如 `--output`、`-f` | 如 `output_path` | `returns` 是 `bytes` / `generator` 时不需要；位置参数时改 `argv` 写 `{output_path}` |

三个真实例子（都是盘上跑通过的）：

```jsonc
// 全开关：值都跟在开关后面
"bind": { "text": "--text", "ref_audio": "--reference-audio", "ref_text": "--prompt-text", "output_path": "--output" }

// 输出用短开关：短开关也是开关，写成一个词
"bind": { "output_path": "-f" }            // 另写 "text_via": "stdin"

// 一个开关都没有：bind 留空对象，去处写在 argv
"bind": {}                                  // argv 里写 {text} 与 {output_path}
```

填错的三种表现：cli 形态里写成参数名（`spk_audio_prompt`）⇒ 平台当场拒；
开关名拼错 ⇒ 上游报 `unrecognized arguments`；同一个槽位在 `bind` 与 `argv` 都写 ⇒ 平台当场拒。

### 位置参数：`call.argv` 里的槽位占位符

上游把要合成的文本或输出路径写成位置参数时（`pkg-cli "文本" out.wav`），命令行上没有开关名，
`bind` 的「槽位 → 开关」表达不了。这类引擎把槽位直接写进 `argv`：

```json
"call": { "kind": "cli", "argv": ["{engine_python}", "-m", "pkg.cli", "{text}", "{output_path}"], "bind": {} }
```

四个名字与 `bind` 的槽位同一张表：`{text}` / `{ref_audio}` / `{ref_text}` / `{output_path}`。
两条规则，宿主都当场拒，不留半真半假的状态：

- **同一个槽位只能有一个去处**：`argv` 里写了 `{text}`，`bind.text` 就必须空着，
  否则一次合成会把文本发两遍，上游多收一个词就错位。
- **位置参数不能缺**：请求里没有这个槽位时宿主拒绝，不让后面的词顶到前一个位置。
  所以可缺的槽位（`ref_text`）不适合写成位置参数。

**全部位置参数时**（一个开关都没有的 CLI）就整条 `argv` 都用占位符，`bind` 留空对象：

```json
"call": {
  "kind": "cli",
  "argv": ["{engine_python}", "-m", "pkg.cli", "{text}", "{output_path}"],
  "bind": {},
  "returns": "file",
  "seed": "none"
}
```

```text
pkg-cli "要合的文本" /tmp/host_xxx.wav
        ^^^^^^^^^^  ^^^^^^^^^^^^^^^ 一个来自 {text}，一个来自 {output_path}
```

**拼装顺序**（`host.py` 的 `build_cli_argv`，四步，没有第五种情况）：

1. 逐个词展开 `call.argv`：`{engine_python}` / `{checkpoints}` / `{engine_dir}` / `{root}` 换成真实路径，
   `{text}` 等四个槽位换成这次请求里的值；
2. 按 `call.bind` 逐槽追加「开关 值」，值为空或空串的槽位不追加；
3. 按 `call.args` 逐个追加合成参数，每个参数的形状由它的 `style` 决定（`value` / `boolean` /
   `boolean_optional` / `join` / `repeat`）；
4. 空白词丢掉；`argv` 为空、或第一个词指向的可执行文件不存在就拒绝启动。

⚠️ **`call.args` 只能表达「开关 + 值」**，位置参数进不了那一张表。所以「全部位置参数」的引擎，
它的所有输入都写在 `argv` 里，`args` 只留真正的开关类旋钮（有开关名的那种）。

⚠️ 向导第 4 步的必填区暂时还只认 `call.bind` 三格，`/wizard/validate` 会对这类名片报
「少了必填项 call.bind.ref_audio」；校验规则在 `tools/engine-wizard/core/validate.js`，
待补。名片本身经 JSON 逃生口可以照常落盘，运行时按上面两条规则走。

### `call.seed` 三态 [实测]

```
"none"                            不可复现 —— 宿主显式拒收 seed（400）
{"arg": "<参数名>"}                引擎自己收
{"mode":"global","scope":"locked","rngs":[...]}   宿主播全局 RNG
```

⚠⚠ **这一段的闸在引擎进程启动时（`host.py` 的 `SeedPlan`），不在装引擎时。**
实测：

| 写法 | 装引擎 | 起进程 |
|---|---|---|
| `"none"` | ✅ | ✅ |
| `{"arg":"seed"}` | ✅ | ✅ |
| `{"mode":"global","rngs":["torch"]}` | ✅ | ⛔ **缺 `scope:"locked"`** |
| `{"mode":"global","rngs":[]}` | ✅ | ⛔ 没列 rngs |
| `{"mode":"global","rngs":["瞎写的"]}` | ✅ | ⛔ 不认识的随机源 |
| 不写 | ✅ | ✅ 按 `"none"` 处理，stderr 打一行告警（2026-11-30 口径） |

⇒ **「装得上」不等于「种子那部分对」。** 这是「装引擎」这道关卡的一个真实盲区。

---

## §6 三道校验

| # | 问什么 | 怎么问 | 状态 |
|---|---|---|---|
| 1 | 装没装 | 纯查盘（解释器/入口/`verify.sys_path` 在不在），几毫秒 | ✅ `envCheck.js` 浅层 |
| 2 | 起得来 | 拿**引擎自己的解释器**去 import 名片点名的模块/类/方法 | ✅ `envCheck.js` 深层 |
| 3 | **出得了声** | 真跑一次合成 | ✅ 向导第 5 步 A 级真跑（查 WAV 有帧）；内容是否正确仍无判据（见 [ENGINE_ONBOARDING_STATUS.md](./ENGINE_ONBOARDING_STATUS.md)） |

⚠️ **1 和 2 是两根轴，不是一根**：`ok` = 装没装，`assets` = 权重在不在。
「环境装好了、权重还没下」是完全正常的中间状态；压成一句「没装」会让人
去重装一遍 7.8GB 已经装好的环境。

> **2026-11-30 补记（围栏两分）**：名片对不对的唯一标准是**真实合成出声**。解析期硬拒只剩
> 「拼不出一次尝试 / 拼出来必错」那一类（形状不认识、自相矛盾、类型写错、缺输出去处），
> 清单由 `lib/engines/hostProfileFence.node.test.js`（G3）冻结；拼得出尝试、只是结果可能不对的
> 四类（参考音频没去处、`call.seed` 未声明、权重落点没交给引擎、`call.args` 有未接入命令行的参数）
> 不拒收，合成时由 `platform_warnings` 说出，引擎输出窗口随 `/api/generate` 的结果与 meta 透传。
> OpenAI 兼容口 `/v1/audio/speech` 返回纯音频字节，警告响应头尚未接线。

⚠️ **第 3 道是唯一的关键路径欠账。** 它的判据「第三台引擎上必须能红」
需要第三台引擎才成立（2026-09-04 Owner 裁决：分两级 ——
A 级跑一次真合成出非空 WAV，B 级只验证宿主拿到合法响应）。

**今天的实际含义：前两道过了，你仍然只能靠手动试一次来确认它真能出声。**

---

## §6b 模型下载的三层分工（2026-11-10）

第 3 步按优先级找入口，找不到才逐级退回：

| 层 | 谁负责找资源 | 平台做什么 |
|---|---|---|
| 一、引擎自带入口 | 引擎的名片声明、自带的下载 / 部署脚本、CLI 的 `download` 类子命令、首次启动的自动下载 | 发现入口、按占位符展开、执行并逐行显示进度；可停止、有超时；执行完重新扫盘 |
| 二、仓库逐文件下载 | 上游 README / 安装文档里的 HF、魔搭仓库链接 | 列清单、逐文件下载、校验大小与 SHA-256；同名文件只补缺失、不覆盖 |
| 三、手贴入口 | 接入者自己贴一条 HF / 魔搭文件直链，或从别处取得的单文件地址 | 用自己的下载器取文件，不解析外部命令行参数：断点续传、HTML 误判、大小核对与半截文件处理；同名文件默认保留，重新下载才覆盖 |

`models.post_download.command`（可选，argv 数组）是第一层里优先级最高的一种：运行期才知道的第三方资源由引擎自己拉，平台只执行并展示进度，不解释命令、不拆参数、不解析输出。允许的占位符只有 `{engine_python}` / `{checkpoints}` / `{engine_dir}` / `{root}`。

⚠️ 安装脚本（也会装环境的那一类）同样算第一层，但第 2 步可能已经部署过：清单带 `installs_env` 与 `already_deployed`，界面明确提示，是否重跑由人决定。CLI 的 `download` 类子命令可能整仓同步并覆盖已下载的主权重，也要如实标出，平台不替人挑。

---

## §7 进程、内存与盘上文件的读法

### 模型位：两种送法，穷举

`weights[].applies_at`：

| 值 | 含义 | 换模型时 |
|---|---|---|
| `launch` | 开进程那一步就吃进内存 | **重开进程** |
| `call` | 进程活着时一次调用换掉 | 发一次请求即可 |

⚠️ **填错的后果不对称**：该 `launch` 当 `call` ⇒ 发一个引擎不读的键、
声音没变、**不报错**。反过来只是多重开一次，慢但不撒谎。
所以解析时兜底取 `launch`。

`weights[].kind`（可选，2026-11-09 起）：

| 值 | 含义 | 合成页的候选 |
|---|---|---|
| `dir` | 这一位装一个模型目录 | 只列子目录 |
| `file` | 这一位装一份权重文件 | 只列文件 |
| 不写 | 两种都可能 | 两种都列（与以前一致） |

它只影响候选怎么列，不影响这一位怎么发给引擎；所以不写不会改变任何运行行为。
声明了却与盘上内容对不上时，候选为空，不退回「整个底模目录」那一个候选。

#### call 位怎么换：`weights[].switch`

call 位本身只保证「选中的值随请求体送到」。有的引擎还要求先单独发一次换权重请求，
这一步由名片声明：

```json
{ "name": "gpt", "param": "gpt_model", "applies_at": "call",
  "switch": { "endpoint": "/set_gpt_weights", "query": "weights_path" } }
```

平台在每次合成前按声明发 `GET <endpoint>?<query>=<选中的值>`；同一个值已驻留就跳过。

- 不写 `switch` = 平台不发额外请求，值只随请求体送。
- ⛔ 走 stdio 的引擎不许写：值随请求体进宿主，声明了也发不出去（解析期拒绝）。
- ⛔ 写了 `switch` 就必须有地址（`default_base_url` 或 `base_url_env`），否则解析期拒绝。

⭐ 这二分法**不问你**，从名片推：有 launch 位 ⇒ 进程=模型 ⇒ 按需起、空闲放；
只有 call 位 ⇒ 进程是壳 ⇒ 可预热、不释放。

### ⛔ 硬限制：一个进程只能带一个 launch 位 [实测]

`MAX_LAUNCH_SLOTS = 1`（`residency.js:182`）。根因：平台把 launch 模型送进
进程的办法是**重定向底模目录**（`{checkpoints}` 占位符），而**一个进程只有一个
底模目录**。

实测行为（`D:/Project/test_script/probe_max_launch_slots2.cjs`）：

| 场景 | 结果 |
|---|---|
| 两个 launch 位 | ⛔ `ENGINE_TOO_MANY_LAUNCH_SLOTS`，**spawn 0 次** |
| 一个 launch 位 | ✅ |
| **两个 call 位（GSV 形状）** | ✅ **不受影响** |
| launch + call 混合 | ✅ |

⚠️⚠️ **拒绝发生在第一次合成时，不是装引擎时。**
`registry.js` 和 `profile.js` 都不含 `MAX_LAUNCH_SLOTS`。
⇒ 名片装得上、界面全正常、**点合成才炸**。

⚠️ 写这个限制时**零测试覆盖**（`residency.node.test.js` 里没有它）。
上面的表是本次实测补的，不是从代码读出来的。

### 内存判据

`memprobe.js`（量真实占用）+ `memledger.js`（记到 `state/engine_memory.json`）。

⚠️ **`cap` 仍在当法官**（`DEFAULT_CAP = 2`），而 `residency.js` 自己的注释
已经写明它当不了法官：

> 「它是个**代理指标**。我们真正想问的是「内存还够不够」，它却去问
> 「我开了几台」，中间靠两个假设换算……真机实测把两个假设都打穿了。」

正解是直接量起之前还剩多少。`cap` 应降级为「账本全 null 时的兜底」——
**这是 B3，尚未执行**。

### 文件名的读法与底模的清单：引擎目录下的 `scan.json`

扫盘（`lib/assetScanner/`）把 `assets/<角色>/models/<引擎 id>/<权重位>/` 里的文件列出来之后，
还能给条目补三个标签：语种、训练轮数、权重版本。语种只在角色自己没有 `meta.language`
时用来找回它（进而决定 `prompt_lang` 与 `text_lang`，已有值始终优先）；轮数只用于界面展示；
权重版本还要拿去查「这一版的底模在不在盘上」（生成页的底模提示按它说话）。
同一份文件回答的第二件事是：该引擎的**全局底模目录**里，哪些文件算推理页底模下拉的候选。

⚠️ **这三个标签的读法不写在平台里。** 每个引擎的文件名约定不同，写死在平台代码里
就等于每接一台引擎改一次平台。约定由引擎自己声明，和名片同一个目录、同样的纪律：

`engines/<引擎 id>/scan.json`，顶层的键只有下面这几个：

| 键 | 形态 | 平台拿它做什么 |
|---|---|---|
| `language_from_name` | 正则数组，必须带 `(?<lang>...)` | 命中后取该捕获组转小写，用来**找回丢失的 `meta.language`**；已有值始终优先 |
| `steps_from_name` | 正则数组，必须带 `(?<step>...)` | 取训练轮数 |
| `version` | 对象 | 只给 `version.slot` 那个权重位里的文件贴版本 |
| `base_models` | 数组 | 全局底模目录里哪些文件算候选（见下面的「底模有哪些」） |

每一条既可以写正则字符串，也可以写 `{ "pattern": ..., "flags": ... }`；
`flags` 带 `g` 或 `y` 立即报错（同一条正则要逐个试文件名，带状态的匹配会让结果
取决于前面已经试过几个）。

`version` 里的判定按顺序试三档，先命中先定：

| 键 | 判据 |
|---|---|
| `header_map` | 版本头 → 版本名。键长必须等于 `header_bytes`，且每个字符都在 0–255（按字节读取，汉字键无法命中） |
| `from_name` | `[{ pattern, flags?, value }]`，文件名里带版本 token 的写法 |
| `from_size` | `[{ below_bytes?, value }]`，**阈值严格递增，最后一项不许写 `below_bytes`**（必须覆盖所有尺寸，否则更大的文件无法确定版本） |

`header_bytes` 不是第四档，是 `header_map` 那条判据的配置：读文件前几个字节当版本头，不写 = 2。

⚠️ `version` 标签不只是显示用途。生成页拿选中模型的 `version` 去查「这一版的底模齐不齐」
（`GenerateTab` → `/api/models/status?version=`），底模的判定在训练侧另有一份实现：
`lib/training/version.js` 的 `versionFromName`，扫描未贴出版本时 `finalize.js:302` 用它
回填同一个 `version` 字段。GPT-SoVITS 的这两处都在本仓库
（`engines/gpt-sovits/scan.json` 的 `from_name` 与 `lib/training/version.js`），
改 token 名要两处一起改，否则界面显示的底模提示与训练实际加载的版本会不一致。

**说明缺在哪一层**（这是标签唯一的静默空间）：

| 情况 | 平台行为 |
|---|---|
| 引擎未安装（`engines/` 下没有它的目录） | 模型照常列出，`meta.assets.scan_convention_notes` 记一条 `engine_not_installed`，一次扫描里同一引擎的日志只打一行 |
| 已安装但没有写 `scan.json` | 同上，记 `no_scan_file` = 平台不推断 |
| 写了但无法读取 | 记 note 的步骤抛 `ENGINE_SCAN_INVALID`（消息指明引擎、键名与改法），扫盘**按引擎**接住它，记成同一条 note（`invalid_scan_file`）；同一角色里其他引擎照常贴上标签 |

第三种两头都不许走：静默跳过，作者看到的是「这个角色的版本标签是空的」，而真实原因是
那份声明没有生效；让整个角色的扫描一起失败，一个引擎无法读取的声明会连累同一角色里的其他引擎。
note 除了进 meta 与服务端日志，还经 `model_notes` 返回给界面，按引擎挂在对应的模型下拉里
（`modelNotesFor`）。note 是写进 `meta.json` 的那一份快照：补好或删掉 `scan.json` 之后，
界面上那句话要等下一次重扫（单角色扫描或全量扫描）才更新。

单角色扫描（`POST /api/assets/:id/scan`）把这条错误原样返回给用户（400 + `code` + `engine_id` + `key`），
要修的是配置不是服务；这个角色照常写进 `voices.json`（登记回答的是「有没有这个角色」，
和某台引擎的约定读不读得出来是两件事）。其他读盘失败仍只进日志，客户端收到通用提示。

#### 底模有哪些：`base_models`

底模是引擎自带的预训练权重，不在角色目录里，而在名片声明的全局位置
（`models.checkpoints_env` 指定的环境变量优先于 `runtime.checkpoints`，绝对化一律经
`lib/engines/checkpoints.js` 的 `resolveCheckpointsDir`）。推理页的底模下拉计算根目录用的是同一处。
⚠️ 开训前的底模体检（`lib/server/assets.js` 的 `checkBaseModelsForVersion`）和训练步骤
（`lib/training/steps/train.js`）仍走 `lib/paths.js` 的回落链，两处不是一个来源：
名片把底模指向别处时，下拉列出的目录和体检查的目录会是两个。合并成同一个来源属于
后续的训练通用化，不在本契约的范围里。

每条声明的格式如下，平台认识的键只有下面这些：

| 键 | 必填 | 含义 |
|---|---|---|
| `slot` | 是 | 属于名片 `weights` 里的哪个权重位。写了名片里没有的位**立即报错**，报错给出该位、名片现有的位、以及两种改法 |
| `name` | 是 | 界面上显示的整串。平台不会把它与任何常量拼接 |
| `candidates` | 是（非空） | 相对底模目录的路径，按优先顺序，取第一个存在的。不许写绝对路径，也不许用 `..` 越出底模目录 |
| `version` | 否 | 该份权重属于哪个版本，给界面分组用 |
| `steps` | 否 | 训练轮数；`null` 表示该份权重没有训练轮数这个概念 |
| `default` | 否 | 界面上的初始选择。同一个位上最多一条，两条并列立即报错 |

三条规矩：

- **写了就是白名单。** 声明过的引擎，目录里另外存放的内容不算候选：底模下拉要的是
  「该引擎认哪些官方权重」，而不是「目录里有几个文件」。
- **不写 = 走通用规则。** 底模目录下按权重位分目录，逐位列出其中的内容；没有分层且只有一个位时，
  整个目录算一份模型。这条规则不区分引擎，社区自行放置的权重同样是候选。
  `scan.json` 整体缺席时底模仍按这条规则列出，只是 `version` / `steps` / `default` 三个标签无法读取（见上表）。
- **`base_models: []` 是错的**，不是「没有声明」。不声明就删掉这一段，留着空数组
  只会让人以为声明生效了。

同一个位上两条同名条目也立即报错（两条都写到 `<位>/<名>`，界面只显示一条）。

底模目录存在、候选一条都无法列出、而 `scan.json` 又无法读取的引擎，
下拉会带一条 `assets.scan_convention_notes`，和 `GET /api/voices/<id>/validate` 的
`checks.scan_convention_notes` 同一份回答；note 的形状只有一个定义处（`lib/assetScanner/engineScan.js`
的 `assetNote`，`conventionNote` 与 `invalidScanNote` 从它造），声明无法读取的引擎额外带 `file` / `key`，
报错原文始终在 `text` 里。单个引擎的声明无法读取只影响它自己的输出，其他引擎照常列出。

这条诊断一路到界面（不再只停在接口 JSON 与日志里）：`GET /api/assets/voices-with-models` 的底模那一行
即使一份候选都没列出也照样端出，note 挂在它自己的引擎下；界面按当前引擎取出那一条，显示在收起的下拉旁边
（`web/src/lib/modelPickers.pure.js` 的 `modelNotesFor`）。某台引擎一个位的候选都没有、又没有 note 可说时，
位下拉整体收起，音色下拉照在，空着的那一格不解释一件平台不知道的事。

底模目录由 `models.checkpoints_env` 指定的环境变量指路、而那个目录里没有文件时，记
`checkpoints_dir_empty`：变量名与它指向的目录都写进 `text`（变量名来自名片，平台不认识任何具体的变量名）。
这条只管「目录被指到了别处」：名片自己声明的目录里没有文件时不记，那是底模尚未下载，引擎那一栏的徽章已经在说。

注释键以 `_` 开头，供阅读的说明不是内容：只有 `version.header_map` 这一层例外，
`_`（0x5F）本身就是一个合法的版本头字节，在那里剥前缀等于把一条真实规则改成静默失效。
那份声明的注释写在上一层的 `version._comment`。

---

## §8 端口

⚠️ **这一节是端口的现状，不是建议。**

一个进程一个端口，写在 `host.py:1066` 的 `ThreadingHTTPServer((host, port), ...)`。

`residency.js:69` 那条注释说：

> 「⛔ 也不许拿端口池大小来当上限：端口有 65535 个，不稀缺。」

**这句话在「能不能连得上」的意义上对，在「该不该占」的意义上错。**
代码算了稀缺性，没算存在感（Windows 防火墙弹窗、`netstat` 里一片
`LISTENING`、与动态端口范围 49152–65535 的其它程序撞车）。

Owner 2026-09-04 裁决：**资源占用形态 = C（全常驻 RAM、按需换进显存）**，
面向低延迟 API 服务。⚠️ 该形态假设多卡机器；8GB 单卡上「100 个常驻」
物理上不成立。这是**部署侧**的事，不影响接入新引擎。

**端口归零（管道化）是 B4，卡在第三道校验后面** —— 没有验收手段就改传输层
是本末倒置。

---

## §9 两个前端共用一条路径

- **Workbench**：`web/src/components/{generate,compare,train,assets,broker,engines}`
- **Flow**（ComfyUI 式画布）：`lib/flowgraph/` + `web/src/components/flowgraph/`
  ⛔ **默认关闭**，要 `FLOWGRAPH_ENABLED=1`

画布的 `io.engine` 节点 **`engine_id` 必填**（Owner 2026-08-28 拍板），
画布不替你挑默认引擎（`adapter.js:97` 抛 `FG_ENGINE_ID_MISSING`）。

### 界面按名片长

`web/src/lib/engines.js` 的判据：「**装一台谁都没见过的引擎，
这里的代码一个字都不用改**」。82 条真函数测试守着（⛔ 不是文本守卫）。

⚠️ 2026-08-31 取证过一件事：`npm run build` 绿 **不证明接线对**。
React 的 prop 传漏了不是错误，是 `undefined`，打包器一个字都不会说。
E1 的判据是「随便挑一个渲染点删掉 `engineId`，必须有一条测试变红」。

---

## §10 纪律（比任何单点能力都重要）

1. **四个文件里不许出现任何具体引擎名**：`registry.js` / `payload.js` /
   `profile.js` / `web/src/lib/engines.js`。各有守卫测试。
2. **不静默忽略**。每一条「设了它但什么都没发生」都是这个项目反复付的学费。
3. **拒绝时不做副作用**。为一次注定失败的请求顺手关掉别人 = 副作用发生了、
   请求还是失败了。
4. **说不知道，不要编**。走到「需要确认」那一支的全部原因就是平台不知道；
   编一个数出来被信了之后，错会算在平台头上。
5. **坏掉的引擎不静默消失**。单独归到 `errors[]`，前端显红。
6. **文档里的每个路径都要验**。2026-09-04 修 README 时实测发现四处过期
   事实（`vendor/tts/`、`vendor/gsv-tools/`、`tools/checks/`、
   `outputs/flowgraph/`），其中「模型文件」一节把 GSV 写成了平台约定。

---

## §11 与其它文档的关系

| 你想知道 | 读哪 |
|---|---|
| **怎么接一个引擎**（操作） | [`../engines/_TEMPLATE/README.md`](../engines/_TEMPLATE/README.md) |
| **每字段怎么填** | [`../engines/_TEMPLATE/manifest.json`](../engines/_TEMPLATE/manifest.json) 的 `_comment_*` |
| **现在在哪、下一刀** | [`ONBOARDING_PLAN.md`](./ONBOARDING_PLAN.md) |
| 真引擎的完整参照 | `engines/indextts2/manifest.json`（真引擎，595 行） |
| 抽象层怎么工作 | `lib/engines/*.js` 的文件头注释（那里是最新的） |
