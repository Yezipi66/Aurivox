# A146 —— `language` 字段与读音投递：我自己这条线的台账

> **为什么单独一份**：Owner 2026-11-03 定的隔离口径 —— 共享台账 [`ONBOARDING_PLAN.md`](./ONBOARDING_PLAN.md) 里那条 A 表别人也在写，
> 而这一刀（`language` 字段 + 语种落点探测 + 三种读音投递方式）**别人暂时没涉足**。所以共享那份只留**一行指针**，
> 正文写在这里，那份文件由我做这条线的人独写，两边不会在同一段落里撞。
>
> **纪律照抄共享台账那三条**（不是重述，是沿用）：做完一刀当场改状态格；证据必须标
> `[实测]`（我在这台机器上跑出来的）/ `[读码]`（从代码读出来的，未实机验证）；不许把「已实现」写成「已验证」。

---

## 0. 现在在哪

| 项 | 值 |
|---|---|
| 分支 | **`work/multiweight`**（base 是 `bad7ffc1`，2026-11-13 重排后的 dev 尖）。`feat/language-field` = `3967eba6` **一笔没动**，同时是备份 ref `refs/backup/multiweight-preconverge-20261113`。旧分支名与旧 base（`7e86299d` / `a55031f8`）见 §0 末十、末十七 |
| 工作树 | `C:\Users\User\.qoder\worktrees\app\10e983\tts_broker_openai_compat` —— `git worktree list` [实测] 只有这条分支由它占着，别人没 checkout |
| 提交状态 | ✅ **现在：`feat/language-field`（`3967eba6`）之上到 `ab468a2e` 共 20 笔**（`git rev-list --count 3967eba6..ab468a2e` = 20，`--left-right --count` = 0 落后 / 20 领先），对 `origin/dev`（`67631d61`）是 **8 落后 / 54 领先**，`git status` 干净 [实测 2026-11-13 重数]；20 笔累计 **72 个文件、+6751 / −1226**。最近三笔 `34d99507`（Broker 换模型面板按名片画全 N 位、配方权重按位名读写）、`c4b054e5`（删掉没人调的 `/api/recipes-models/:role` 与 `enginesInMeta`）、`ab468a2e`（末二十二 那笔台账），见末二十二。逐笔经过见末十七～末二十二。**⚠ 订正一处自己数漏的**：上一版本格与末二十二、共享指针写的「19 笔 / +6750 / 53 领先」是 `c4b054e5` 那一刻的数，**台账那笔 `ab468a2e` 自己没算进去**（它 2 个文件、+5 / −4，净 +1 行）⇒ 到它为止是 20 笔 / +6751 / 54 领先。本笔订正在 `ab468a2e` 之后、只动两份 md，不计入上面那组数。⬇ 以下是上一轮的记录（数字是 `c4b054e5` 那一刻的），保留不抹：✅ **`feat/language-field` 之上 15 笔**（`git rev-list --left-right --count` = 0 落后 / 15 领先），对 `origin/dev` 是 **5 落后 / 49 领先**，`git status` 干净 [实测 2026-11-13]；最近一笔 `8cf4b6fe`（配方按名片的位名存权重、补齐 v4 那一格、不 bump schema，见末二十一）。15 笔累计 62 个文件、+6261 / −850。逐笔经过见末十七～末二十一。⬇ 以下是上一轮的记录，保留不抹：✅ **`feat/language-field` 之上 13 笔**（`git rev-list --left-right --count` = 0 落后 / 13 领先），对 `origin/dev` 是 **5 落后 / 47 领先**，`git status` 干净 [实测 2026-11-13]；最近一笔 `105ad144`（配方分发按名片的位与 param 送权重，见末二十）。逐笔经过见末十七～末二十。⬇ 以下是上一轮的记录，保留不抹：✅ **`feat/language-field` 之上 11 笔**（`git rev-list --left-right --count` = 0 落后 / 11 领先），对 `origin/dev` 是 3 落后 / 45 领先，`git status` 干净 [实测 2026-11-13]；最近一笔 `c8c1b15e`（候选来源那一层，见末十九）。逐笔经过见末十七～末十九。⬇ 以下是第 0 刀当时的记录，保留不抹：✅ **已落五笔本地提交**（第 0 刀）：`7e88ffe7` 名片两格 / `6a8d9f4e` 投递出口 / `dc1dfd0f` 前端开门 / `40c7deb1` 向导探测 / `d41f095d` 本台账+指针；32 个文件、4531 行增、集合互不相交，`git status` 干净 [实测 2026-11-04] |
| push | ⛔ **未 push**。Owner 那句「先不push」还没撤销，撤销后也只 push 自己的 feature 分支 |
| 本分支的基线 | ⚠ **这一格记的是 2026-11-05 那次，之后又动过两次**：2026-11-13 整条 33 笔重排到 `bad7ffc1`（末十七），随后汇合外围栈 10 笔（末十八）。**现在的 base 仍是 `bad7ffc1`**，对 `origin/dev` 落后 **8** 笔（dev 这一轮又往前走了 3 笔到 `67631d61`「失败诊断收成平台一份」，**没再重排**）。`merge-tree --write-tree` 干跑 **3 处撞车**：共享台账、`lib/engines/supervisor.js`、`lib/services/synthesisService.js`，**三处都是两边在同一处各加行、两边都留即可**（synthesisService 两处是本线 `pronRequestError` 提前抛与远端 `segmentFailureBody` 包 body；supervisor 那处位置从 :403 挪到 :428），`lib/routes/synthesis.js` 这次**自动合**；逐处见末二十二。**共享台账编号第四次被占**：本线两行现在是 **A149**（语种/读音）与 **A150**（多权重位），A148 已被远端 `67631d61` 占走。**是否重排归 Owner 点一句**。⬇ 上一轮的记录保留不抹：对 `origin/dev` 落后 **5** 笔（dev 这一轮又往前走了 5 笔到 `6cfb10ea`，没再重排；交集 3 个文件与 `supervisor.js:403` 那处两边都留的解法见末二十）。**共享台账编号第三次被占**：本线两行当时是 **A148**（语种/读音）与 **A149**（多权重位），A146 / A147 已被远端占走。⬇ 原文保留不抹：✅ **2026-11-05 已重排**：整条 26 笔逐笔 rebase 到 dev 尖 `7e86299d`（旧 base 是 `a55031f8`，当时落后 11 笔）。撞车三处：`lib/routes/engines.js`、`lib/services/synthesisService.js`、共享台账 `docs/ONBOARDING_PLAN.md` 的 A 表 ⇒ 前两处两侧都保留，本线那一行编号由 A54 改成 **A64**（远端那批占了 A54–A63）。逐笔重放与验收数字见 §0 末十 · ⚠️ **订正一句我上一版写在同一行的预检结论**：当时按 `merge-tree` 干跑写的是「唯一撞车的是 A 表，`lib/server/synthesis.js` 与 `GenerateTab.jsx` 能自动合」，实测推翻的正是那一句的前半 —— 两个代码文件也撞，只是撞的内容全是加行。`merge-tree` 报的树级撞车位置与逐笔重放的撞车次数不是一回事：重放时 A 表那一处一共要解 **8 次**（每一笔改到本行文档的提交都撞一次），两个代码文件各撞 1 次 [实测 2026-11-05 逐笔数下来的] |
| 两道合并门 | ⛔ **都没过**：① 真机 GPT-SoVITS 出声 ② 浏览器界面走查。走查做不了的根因见 §5。这一刀改了界面（语言栏换成可打字的控件），所以②的欠账落在这一刀头上 |
| 语言栏现在的形状 | 一个控件：候选（名片声明的取值范围 + 这台引擎上打过的）加自由打字，定宽不推布局；非声明取值与没声明值域两种情况各有一句说明。见 §3.5 |
| Owner 的三条要求 | ① 定义 `language` 字段并想清楚能不能自动找到那个参数 ② 前端语言下拉绑定这一格的声明、声明有才有框 ③ 实现说好的三种投递方式 |
| 2026-11-04 这一轮（「还有很多抽象层不成立」） | §8 那张对照表从 6 行扩到 **15 行**（本轮末再扩到 17 行，见 §0 最后两行），「要同步的去向」逐处定到行（PR #27 / #31 / #32 / #33 / #40 的正文、`issue #26` 那份契约说明与正文 §7.1 / §7.2、`docs/ENGINE_ONBOARDING_CONTRACT.md` §4 / §9、向导 `fieldmeta.js`、`_TEMPLATE/manifest.json`）。本地按它改的只有两处代码注释（[lib/engines/profile/languages.js](../lib/engines/profile/languages.js)，其中一条是我自己写错的，见 §8 第 9 行）加本文件 §0 / §1.1 / §3.4 / §5 / §7 / §8 与共享台账 A54；其余全是共享动作，「先不push」没撤销前一条不做 |
| 2026-11-04 这一轮的读音段（Owner 指出侦察缺口） | 新增 §3.6（逐字读音按一手材料复核：CosyVoice3 `[j][ǐ]` / IndexTTS 2.5 `<字\|读音>` / IndexTTS 2.0 裸后缀 / Fish Audio 未确认 / GSV 只有 `overrides`）和 §3.7（本机那份 indextts2.5 源码读到底：语种与读音两个能力都不在平台跑的那条 argv 上）。⇒ §8 第 14 / 15 行、§3.4 三行按本机源码改正、A54 那句「逐字 / 音素级读音归 GSV 专属」作废。**投递代码零改动**这一条量过、不是推的 |
| 2026-11-04 这一轮末（Owner 两条口径：开栏不归平台判、没装就克隆） | ① 「多语言那一列填上 `--lang` 也好 `--language` 也好，就把前端的能力开放」——**现有代码本来就这样**（`lib/engines/profile.js:333` 只要那格或 `maps.text_lang` 在就交出一个 `language`，[web/src/lib/engines.js:81](../web/src/lib/engines.js) 的 `hasLanguageBar` 只判 `!!engine.language`），平台不加「这条入口认不认这个 flag」那一层门控，我上一版那句「接法三选一待 Owner 定」撤下（§3.7 末、§5、§8 第 15 行）。② CosyVoice3 本机没装 ⇒ 浅克隆上游读，§3.2 第四型与 §3.4「换端点那一型」两处补上一手依据：那台全文零 `--lang`，语种落在 `inference_cross_lingual` 这个方法上，所以它那一列**留空才是对的**。「本机装没装」不是能不能拿一手材料的理由，这一条已进 §3.6 漏因第 3 条 |
| 2026-11-04 这一轮末二（Owner 亲自给出两条做法：「你仔细听我说，记好」） | 新增 **§3.8**：① 多语言混合 = 框选语种后**走项目已有的切段合成**，逐段发给引擎、后端拼起来，不依赖引擎自持混说；代价是切碎模型自己的连贯性，所以「框了才分段、没框整段交引擎」两支并存。同一句里带出 **No Set /「不指定」= 那个字段这次整个不发**，读码量出三个出口今天都做不到（`payload.js:54-60` CORE 只跳 `undefined`、`synthesis.js:78` 硬兜底 `"ja"`、`host.py:617` 把 `None` 当实参递下去；argv 那支 `host.py:239-240` 反倒是现成的），并且**必须能按段带**。② 音素级 = 现有面板照搬，之后**进一个校对框，框里就是马上发给引擎的那份文本**，样式可预设。⚠️ 这一条替掉我上一版提的「扩 `pron.notation`」改法（§3.6 三处口径第 ② 条已就地标废，§8 新增第 16 / 17 行）。本地一行代码没动，先记口径 · **同日两次订正**：我第一版把这条写成「缺的是切分的依据」，Owner 一句「前端不是有切分嘛？项目你看了吗」打回；我第二版改口说成「`HanFinalPreview` 那批语种族就是切分，只差从预览升成输入」，Owner 再打回 ——「我们说的切是因为太长了，引擎合成长音频很难，所以要切段合成这种的切」。正解：那条流水线是**按长度切段合成**（`synthesisService.js:222` `softLimit` 来自名片 `max_chars` → `:353` `splitJapaneseText` → `:360-390` 逐段一次请求 → `:420` `concatWavFiles` → `:426` `computeSegmentBounds`；`:220` `engine_batch` 是反面的「整段交引擎自己切」那一支），框选的语种是**挂到这些已有段上**，界面上的 `HanFinalPreview` 只是一份显示、不是这条链路的输入。§3.8 第一条按这个重写。 · **同日第三次（Owner 给出顺序）**：「混排（第一次切段）→ 第二次切段（防太长）→ 音素」 —— 我那一版记的「两处还没覆盖的（短句触发、一段内多语种）」被这个序直接消掉，不是要 Owner 定的事；差量见下一行 |
| 2026-11-04 这一轮末三（Owner 给出三步顺序） | **§3.8 第一条改成三步顺序**：按语种第一次切段 → 每个语种段按长度第二次切段 → 音素级在切完之后。按码逐步核过：第二步整条现成，**第三步今天就已经是段级的**（逐段 `generateOneSegment` → `buildTtsPayload` 里的 `deliverText`，[lib/server/synthesis.js:73,122-123](../lib/server/synthesis.js)）⇒ 零改动；要新加的只有「按语种边界下刀」和「每段一个 `text_lang`」（`remapOverridesForSegment` 只换覆盖键，[lib/util/positionOverrides.js:73-93](../lib/util/positionOverrides.js)，`text_lang` 逐段不变）。§3.8 第二条跟着改：定稿框**粒度按段**，而顺序里唯一没被保护的是长度（第二次切段在标记展开之前）⇒ 标记后复核算长、超了响。§7 第 12 / 13 条同步。代码一行没动 · **同日第四次（Owner 定第三步的界面粒度）**：「不要让用户分段编辑，还是一体的…但是传进去的时候，那我们就得分段了」⇒ 我这一行上面那句「第三步零改动」**作废**：定稿是一体的，投递就得从段级上移到整篇一次、且不重投，两把切段刀要把标记 token 当原子（`splitJapaneseText` 最后那一刀按字数强切会切破 `<字\|拼音>`），切段与坐标按定稿文本算。反过来，长度那一头被这个序保护了（切段在标记展开之后），我上一版写的「顺序里唯一没被保护的是长度」也作废。见 §3.8 第一条末与「定稿框带来的结构后果」 |
| 2026-11-04 这一轮末四（Owner 点头「你从第 0 刀开始吧」⇒ 第 0 / 第 1 刀落地） | 分支基线 `a55031f8` 之上现在 **11 笔全在本地**（「先不push」未撤销）：第 0 刀六笔收尾，第 1 刀「不指定」四笔 —— `66252bdf` 语言栏加显式候选、`72900319` Node 这侧真的不发那个键、`47589bdc` 宿主 argv 与反射两条出口、`cfa5f1b8` 那条注释过守门 + 本笔台账。**哪条跑过、哪条只读过**按出口写在 §3.8 那张表下面那段：本机**没有 python 解释器**，宿主那两条只经过阅读与一条跨端文本对照（`languageField` 里那份 `NO_SET_LANG` 从两份扩到三份）；⛔ **真机 GSV 出声、浏览器界面走查两道合并门仍未过**；验收时另外数出**第四个出口今天不收这个记号**（`/v1/audio/speech` 的 `language` 走 `SPEECH_LANG_ALIAS`，表里没有就退回 Auto 并发一条 `X-Language-Warning`，要不要收属 §7 第 5 条那条待表态）。全量 `node tools/run_tests.cjs`：**3460 条 / 3364 绿 / 31 红 / 65 跳过**，与基线 3436 / 3340 / 31 / 65 比是 +24 条全绿、**红数一条没多**（那 31 条红的公共根因是 `pythonResolve` 看不见引擎 venv，见 §5）。§7 第 11 条标 ✅（但它给的是**全局**值，「那一段不指定」仍等第 12 条），第 12 / 13 刀代码未动 |
| 2026-11-04 这一轮末五（第 2 刀后端接线落地） | §7 第 12 条的后端那一半做完：`buildLangRuns` 接进 [lib/services/synthesisService.js](../lib/services/synthesisService.js)，执行序成为「折族 → 每族各过 `softLimit` → 一条扁平段序列 → 逐段各带一个 `text_lang` 发 → 拼」，族数大于一时整段那一支（含 `split:false` / `engine_batch`）让路，「不指定」第一次真的按段带。**`langRuns.js` 一行没改**（那一刀定的边界：折族不认识切段预算）。守卫 `synthesisService.nails` **+10 条**（43 → 53）[实测 2026-11-04 跑过]，全量 `node tools/run_tests.cjs` **3484 条 / 3388 绿 / 31 红 / 65 跳过** ⇒ 红数一条没多（同一批环境红，见 §5）；⛔ 两道合并门仍未过，且这一刀把「段数变多 + 段间静音」推到真机上才能判。接线时数出一条新的形状问题（标点自成一族、没人并，待表态）与一条已实测的副作用（族边界上的空白被切段器削掉，`segments[*].text` 拼起来不再等于原文），都在 §3.8 那两段末 |
| 2026-11-05 这一轮末六（Owner 四条表态里的两条落地：标点跟左邻、出口纯透传） | 基线 `a55031f8` 之上现在 **18 笔全在本地**（本笔文档是第 19 笔，「先不push」未撤销）：`06ef1a4c` 把折族那层「整族都是空白才可并」的判据扩成「整族都是空白与标点」（`SILENT_RUN_RE`，数字与字母按 Owner 那句不在内），`d451cd42` 删掉出口那张 `SPEECH_LANG_ALIAS` 改原样透传并顺手闭合第 1 刀欠的第四个出口。**验收是自己数出来的**：`你好。世界` 框 zh + ja 现在折成**两族**、过一次长度切段发出去**两段**（此前是 [0,2]zh / [2,3]「。」自成族 / [3,5]ja，Owner 那句「哪来的句号」量的就是中间那一族只能产出一段只含句号的投递），全篇仍首尾相接、拼起来逐字符等于原文；守卫 `langRuns` 14 → 22、`synthesisService.nails` **53 条断言一行没改**、`synthesis.enginePayload` 7 → 12、`broker.integration` 21 → 22、三道守门 30/30，全部 [实测 2026-11-05 跑过]。全量在干净树（只剩本笔文档未提交）重跑：**3498 条 / 3401 绿 / 31 红 / 66 跳过** ⇒ 与上一行那版 3484 / 3388 / 31 / 65 比是 +14 条（8 + 5 + 1），**红数一条没多**，红的仍是同一批环境绑定（python 解释器 / venv / uv / torch 安装 / 向导 env）。**两条如实报**：① 标点那一刀的自检把全量写成 3432 绿 / 30 红 / 36 跳过，我在干净树上复现不出来（那一次 `broker.integration` 的跳过与执行之间漂了），台账只留我这次数的数；② 纯透传那一刀为了跑 `broker.integration` 临时 `npm install` 过根依赖、跑完移走恢复 —— Owner 那条「`npm install` 要先点头」的约束没先问就用，记在这里。落地的同时**数出一处早已在的 500**（不是这两刀带进来的）：`auto_zh_ja` / `auto_zh_ja_yue` 命中 `auto_base_lang` 那个门之后要读资产登记，而那是两个分支各自块里声明的局部量，在门那一行取不到 ⇒ ReferenceError → 500；`git log -S` 定在 `6ea8c465`（采用版本控制那一笔），旧基线 `a55031f8` 同样炸（新基线 `7e86299d` 上同样在，见 §0 末十 ③），而界面上那张名片的默认语种恰恰可能就是 `auto_zh_ja_yue`。要不要单开一刀修那个作用域，见 §5 那一行新的待表态。纯透传落地时一并改了界面 API 指南卡那两处旧契约文案（中英各一处 bullet 加一处段落，[web/src/components/common/Fields.jsx](../web/src/components/common/Fields.jsx)，独立一笔 `f6ecb390`）：「裸码归一为 `all_zh`」「不认识就回落 `auto` 并发 `X-Language-Warning`」今天已经不成立，`X-Language-Warning` 只剩「没人填」那一条路会发；`docs/CHANGELOG.md` 里那句是 v1.0.4 的历史记录，不改写历史。⛔ 两道合并门（真机 GSV 出声、浏览器界面走查）仍未过，且改了 `Fields.jsx` 要 `npm run build` 才看得到，本机没装根依赖 ⇒ 界面走查这一步现在做不了 |
| 2026-11-05 这一轮末七（§7 第 12 条剩下的那处前端：框选候选改按名片取值范围） | §7 第 12 条的 ① 落地，`b77aec1d`（子 Agent 写，9 个文件全在 `web/`，`lib/` 零改动）+ `ce233b1e`（我验收时数出的那处缺陷）。**改的是什么**：候选表从写死的三个平台词换成「Auto + `languageChoices(engine)` + 平台回落」，与语言栏同一份来源；`normalizeAssignments` / `parseLangOverrides` 的合法性判据换成「非空写法即合法」，族名只留给界面（配色、分组、读音标注、预览的 `lang`），投递的仍是原样写法；名片没有语种落点时那一栏不画并说明原因。**名片实测**（我自己逐个读 `engines/*/manifest.json`）：只有 gpt-sovits 声明 `language`（`param=text_lang`、`default=auto_zh_ja_yue`、choices 6 档 `auto_zh_ja_yue / all_zh / all_yue / all_ja / en / all_ko`），拿真名片跑出来的候选是 `auto_zh_ja_yue`、`NO_SET`、`all_zh`、`all_yue`、`all_ja`、`en`、`all_ko`（顺序就是 Auto 在首、「不指定」紧跟其后、名片那几档照名片顺序），框 `all_yue` + 「不指定」产出 `{"@0":"all_yue","@1":"NO_SET"}` 且回读不丢。**我验收时数出的那一处缺陷**：方块角上那个短标记仍按族名取，而 `hanLangFamily` 认不出哨兵 ⇒ 选「不指定」再拖，每个字角上印的是 `NO_SET` 这串代码里的名字（下拉、图例、悬停三处早已走界面词），`ce233b1e` 改问同文件已有的 `segmentName` 并补一条源码钉子。**验收数字是我自己重跑的**（树干净、根 `node_modules` 不在）：新守门文件 `hanLangChoicesGate.node.test.js` 17 条全绿；`web/src` 全部 28 个 `.node.test.js` **410 / 410 绿**；`lib/toneGuard` + `web/src/toneGuard` 5 条绿、`tools/guard_han_text_arg.cjs` OK；全量 **3515 条 / 3418 绿 / 31 红 / 66 跳过**，较上一行那版干净树基线 3498 / 3401 / 31 / 66 是 +17 条全绿（子 Agent 的 16 条 + 我那 1 条），红的 31 条**逐名与基线一致（diff 为空）**，还是那批环境绑定。子 Agent 自报的 3514 / 3417 / 31 / 66 与 409 条 web 绿跟我数的差一条，就是我补的那条钉子。**顺带核了线那一侧接得住**：`payload.js:65-70` 那条 `isNoSet` 由四条写入路径共用，`synthesisService.js:398` 把段所属族的写法原样赋给 `segmentCfg.text_lang` ⇒ 界面上选「不指定」真的能一路走到「那一段不发语种那个键」。**要订正我自己写过的两句**：§3.8 那段末与 §7 第 12 条末都写着「`HanFinalPreview` 那份『没框的字继承前一个语种』与线上『未框的位置留语言栏那个值』不是一回事，这条与 ① 同一刀收口」⇒ 这一刀没带它，收口要 Owner 定哪一侧动（见 §5 新那一行），我把那两句改成指向那条待表态。**本笔之后本地多少笔要看 SHA，不要看序数**：到 `23f61ec4` 为止 `git rev-list --count 7e88ffe7~1..23f61ec4` = **23 笔**（`7a4b038a` 第 19、`b77aec1d` 第 20、`ce233b1e` 第 21、`047e2019` 第 22、`23f61ec4` 是那次笔数订正第 23；写这句话的这笔属台账维护，不再往那条线上加序数）。「先不push」未撤销。⛔ 浏览器界面走查这一刀尤其要人做：候选表、初值、空落点那三处都是 JSX，本机跑不了 vitest，只有源码钉子 |
| 2026-11-05 这一轮末八（Owner 三条表态：#97 音素不参与切分 / #96 预览那份语种归属按老逻辑判据 / #95 反问「咱们什么时候要做这个东西了」） | **① #97 定了，第 3 刀那三处连锁作废**。原话：「音素虽然是一体展示，音素只是展示的方式，本身不直接参与切分…你在前端调整音素肯定是展示一整段的，具体传进去的时候，就是分三部分…每一部分再根据自己的切分规则进行切分，本身音素不参与切分啊」（举的例子是 `博物馆馆长长得一表人才`(中) / `也很有学识`(粤) / `今天他给我展示了馆里长长的禅杖，真是长见识了`)。⇒ 切分的输入**始终是原文**：第一次按框选的语种边界折族、第二次按各自那档的切段规则（`softLimit`）切，音素展开只决定「那一段最终发出去的文本长什么样」，不参与也不影响在哪下刀。这正是**今天已落地的形状**（`buildLangRuns(text, cfg.lang_overrides)` 吃原文，`deliverText` 坐在 `buildTtsPayload` 里逐段调，[lib/server/synthesis.js:73](../lib/server/synthesis.js)），所以：**3a「投递点从段级上移到整篇一次」作废**、**3b「两把切段刀把标记 token 当原子」作废**（切段时标记还不存在，没有可被劈开的 token）、**3c「原文 @N → 定稿 @N 的坐标平移」作废**（折族与切段一直在原文坐标上，段内换算仍是现成的 `remapOverridesForSegment`）。我上一版为「定稿是一体的」推出来的那三处（§7 第 13 条、§3.8 第一条末、那张三步表的第 2 / 3 行）都是我的推，不是 Owner 的话 ⇒ 按「评审沉默不等于点头」先问，这一问把三处一起撤掉，第 3 刀剩下的只有 **3d：一个单选的格式选择器 + 那一份定稿的显示**，它仍撞 #94 那句待再定。**② #96 定了判据，且这条不是待办而是能当场做的**：「默认所有汉字都是中文，粤语用打分制，日语用污染制度，污染整个标点符号前后围住的端，主要是逗号句号书名号双引号，单引号还有日语的那个引号，这些都是老逻辑了」。我按这句去引擎侧核，逐条对得上（[engines/gpt-sovits/infer/TTS_infer_pack/TextPreprocessor.py](../engines/gpt-sovits/infer/TTS_infer_pack/TextPreprocessor.py) `resolve_auto_multilingual` 约 :266-305；clause 边界集 `_SENT_END` 与 `_QUOTE_PAIRS` 约 :38-52，含 `，、。！？…;:` 与「」『』“”‘’（）()〈〉《》【】；假名在 clause 内 → ja；粤语加权 `strong*2 + weak − han*0.05 > 1.5` → yue；否则落 base，base 不是具体语种时归 zh）。前端已经有一份逐条镜像（[web/src/lib/autoLanguage.js](../web/src/lib/autoLanguage.js)，文件头写明它是那台引擎的 mirror）⇒ **语言栏停在 Auto 时预览与线上同源，那条不齐不在 Auto 这一支**。**我在这条上写错过一次诊断，落地时按 HEAD 逐行读回来订正（错话留在台账上，不抹）**：上一版写的是「没框的汉字继承前一个语种，语言栏钉 `all_ja` 而正文纯汉字时预览画中文」⇒ 读码作废：`charLang` 那一条取的是 `inferredHan?.[index] \|\| direction?.base \|\| 'zh'`，而钉成具体档时 `inferredHan` 是空对象，所以那一支拿到的本来就是 `direction.base`（`hanOverrideDirection` 已算好 `all_ja`→ja），与线一致。真正在「继承」的是**没有脚本信号的那些位置**（标点、数字、空白，`charLang` 返回 null）：`HanFinalPreview` 里 `detected \|\| previous` 配一个写死的起值 `previous = 'zh'` ⇒ **开头那一段**（左边还没有任何位置定过语种）无论语言栏钉成哪一档都画中文，而线上那一段发的是语言栏那一个写法。按 Owner 这句改成「开头那一段的显示取语言栏那一档对应的族」，Auto 那一支取音色族（与引擎在小句里既无假名也无粤字证据时的回落同一件事），框住的位置仍按那个写法本身，其余没有信号的位置继续跟左邻那一段（与 `langRuns.js` 那条「标点跟左邻」是同一判据，见本节上面那一行）。「不指定」那一档这次不动显示：线上是「那个键整个不发」，引擎收到没有语种时用它自己的默认，本机没有 python 解释器、跑不了真引擎，那个默认是什么不能猜。**③ #95 Owner 反问**：「什么 `auto_base_lang`，咱们什么时候要做这个东西了？」⇒ 答：不是这条线要做的东西，`auto_base_lang` 是 GSV 那台 Auto 无假名 CJK 回落用的既有参数，那条门（[lib/routes/synthesis.js:342-346](../lib/routes/synthesis.js#L342)）和它读块外 `const voiceReg` 那一行都是既有的（`git log -S` 定在 `6ea8c465`，旧基线 `a55031f8` 同样在（新基线 `7e86299d` 上同样在，见 §0 末十 ③））；它进这条线的视野只是因为纯透传之后外部客户端能发 `language: "auto_zh_ja"` 撞到它。可达条件是 `rp.auto_base_lang` 为空 ⇒ 界面路径基本不撞（`GenerateTab.jsx:521` 会填），要撞得是 OpenAI 兼容那条路径。留给 Owner 一句处置：单开一笔小修（那一行换个在作用域里的来源）还是划到那条路由自己的账上不动。我这一刀的测试（`synthesis.enginePayload` 那条 `/voiceReg is not defined/`）先留着，它是既有事实的登记，不是这条线的回归。代码这一轮只动了 ② 那一处前端（`web/`），数字见下一行 |
| 2026-11-05 这一轮末九（#96 那一处前端落地：最终预览里没说法的位置按语言栏那一档） | 一笔代码 `d953762a`，两个文件全在 `web/`（`components/pron/HanReview.jsx` 与那条守门 `components/pron/hanLangChoicesGate.node.test.js`），`lib/` 一行没动。**取值改成三档补**：① 位置自己有没有说法（`charLang`：框住的取那个写法本身、汉字按语言栏那一档、假名与拉丁与谚文按脚本）；② 语言栏钉成具体档而这个位置要发音（数字）取语言栏那一档，因为线上它就在没框的那一段里、带的是语言栏那一个写法；③ 其余（标点与空白，以及 Auto 时的一切）跟左邻那一段，开头没有左邻就跟右邻，整篇都没有说法才落到语言栏那一档。③ 那一条「可并走」的字符集与后端 `SILENT_RUN_RE` 同源，新加一条跨文件守卫逐字符比那两份成员集（`[ \s \p{P} \u2669-\u266C ]`，数字不在内）。**我上一版写「『不指定』那一档这次不动显示」，落地时改了，就地订正**：那一档的 `direction.base` 是音色族，而 `charLang` 给没框住的汉字取的就是它，若标点与数字另写一个 `zh` 字面，同一份线上只发一段的文本在界面上会被画成两个不同族的框；现在那三类位置与汉字走同一条取值。不改的是它那一档**发什么**（仍是一个键都不发）与框住的位置仍显示「不指定」。**新加一句用户可见文案**：最终预览那一段的悬停在「不指定」那一档换成「这一段不发语种那个键」/ "This run sends no language key at all"，替掉把哨兵词印成语种写法那一句（与 `ce233b1e` 同一类缺陷的第二个出口）。**验收数的是我自己跑的两条**（临时脚本在 `$TEMP`，未提交，所以数只在我这台树上按下面这步可复现：把 `git show HEAD:` 与工作树两版取值循环原样抠出来对跑，再把工作树那一份的分组与 `buildLangRuns` 的段边界逐字符比）：**480 组**（12 串正文 × 5 档语言栏 × 2 种音色 × 4 种框选）里改前改后输出不同 **216** 组，其中语言栏停在「不指定」的 **37** 组；与后端折族的边界对了一次（跳过 Auto 与正文含脚本信号的那几组，那是预览按脚本多出来的说法、不是边界错位）**查 320 组，齐 296，不齐 24**；不齐的那 24 组逐字符摊开只差 **24 个位置，其中要发音的字符 0 个**，形态一种：**紧跟在框选汉字之后那一个标点**，预览并进左邻那一段、线上把它留在后一段（后端按整族判可并、界面按单个位置判，要逐位对齐就得把 `buildLangRuns` 抄进界面，我没做）。这一条**改前同样**（对跑清单里它不出现，本刀没动它），登记在 §5。**守门数字（干净树，根 `node_modules` 不在）**：`hanLangChoicesGate` + `autoLanguage` 两文件 **26 条绿**、`web/src` 全部 `.node.test.js` **415 / 415 绿**、`lib/toneGuard` + `web/src/toneGuard` **5 条绿**、`tools/guard_han_text_arg.cjs` OK；全量 **3520 条 / 3423 绿 / 31 红 / 66 跳过**，较上一行那版基线 3515 / 3418 / 31 / 66 是 **+5 条全绿**，红的 31 条**逐名与基线一致（diff 为空）**，仍是那批环境绑定（`pythonResolve` 看不见引擎 venv）。笔数按 SHA 数：`git rev-list --count 7e88ffe7~1..d953762a` = **25 笔**（上一行到 `23f61ec4` 为止是 23 笔，中间是 `5ebbb452` 与本笔代码）。台账维护那几笔也在这条计数里，所以只看 SHA、不写序数。「先不push」未撤销。⛔ 两道合并门仍未过：这一刀全是 JSX，本机跑不了 vitest，只有源码钉子与上面那两条对跑，**浏览器界面走查必须人做**（要看的是开头带引号或空格的正文、带数字的正文、以及语言栏停在「不指定」时那一段的悬停）。🟡 顺带数出一条既有的、本刀没动的同类不齐：语言栏取的是没有汉字族的写法（名片实测的 `en` 就是）时 `hanOverrideDirection` 返回 null ⇒ 框选那一栏不画，而最终预览仍把汉字画成中文，线上那一段发的是 `en`，见 §5 那一行新的残留 |
| 2026-11-05 这一轮末十（Owner 点头重排基线：「如果不冲突，直接rebase到现在远端的dev先」，随后又问「逻辑应该是没有冲突的吧，但是wizard那边好像有新东西，就是可选能力」） | **整条 26 笔逐笔 rebase 到 dev 尖 `7e86299d`，本行之前那一版台账与代码全部换了 SHA**（旧 tip `cb6c7b0b` 仍在本地标签 `pre-rebase-20261105` 上，随时可回去对）。**撞车三处，解法都是「两侧都留」**：① [lib/routes/engines.js](../lib/routes/engines.js) `describeEngine` 的返回对象里，远端加 `declared_inputs` / `output_formats`，本线加 `language` / `pron`，同一段加行 ⇒ 四格并存；② [lib/services/synthesisService.js](../lib/services/synthesisService.js) 顶部 require 块，远端三条（`registry.requireEngine` / `declaredInputs` 那三个函数 / `pathResolver`）与本线的 `pronDelivery` 加 `pronRequestError` 那个 helper 并存，远端那三段新块（权重位、`audio_inputs`、`format_input`）落在 `resolveReference` 之前、本线的折族落在段序列那一环，两处互不读对方的变量；③ 共享台账 `docs/ONBOARDING_PLAN.md` 的 A 表：远端那批占了 **A54–A63** 十行，本线那一行由 A54 改成 **A64**，放在 A63 之后。**「逻辑冲突」这一条按 Owner 的直觉核过，答案是确实没有**：远端的可选能力读的是 `call.args.*.role` 那三个值（`device` / `audio_ref` / `output_format`，见 `lib/engines/declaredInputs.js` 的 `ROLES`）加 `weights[]` 与 `output_formats[]`，本线读的是名片顶层的 `language` / `pron` 两格（`language.param` 还要与 `maps.text_lang` 对得上），两套互不进对方的名单；把远端整个向导与引擎层 `git grep` 一遍 `language` / `pron`，命中 **5 个文件、逐条都在合并基线 `a55031f8` 上就已有**（`fixture_gsv_answer_sheet.json` 与两份 fixture 里那个 `pron_overrides` 参数名、`makeFixtureEngines.cjs` 那两行，以及向导预览里那句「Target language:」标签，它原本写作 `MainArea.jsx` 的 `t('Language', '目标合成语言')`，那一整块被远端删掉了 ⇒ 远端没有引入任何一个语种或读音的**名片概念**）。**验收数字是我自己重跑的（干净树）**：全量 `node tools/run_tests.cjs` **3616 条 / 3518 绿 / 31 红 / 67 跳过**，与重排前那版 3520 / 3423 / 31 / 66 的差是 **+96 条 = 95 条绿 + 1 条跳过**，全部来自远端新增的测试文件（`declaredInputs` / `deviceValue` / `hostProfile` / `optionalCapabilitiesRender` 与 `Wiring` / `weightSlotWiring` / `computeAutoFill` / `readmeEntry` / `hostRefText` / `synthesisRefText`）；**红的 31 条逐名与基线一致（两份名单 diff 为空，只在新的里有 0 条、只在基线里有 0 条）**，还是那批环境绑定。四道守门重跑：`hanLangChoicesGate` + `autoLanguage` **26 条绿**、`web/src` 全部 `.node.test.js` **415 / 415 绿**、`lib/toneGuard` + `web/src/toneGuard` **5 条绿**、`tools/guard_han_text_arg.cjs` OK。**最强的一条证据（比测试号更硬）**：把本线这 26 笔的累计补丁按文件逐行比两版（旧 `git diff a55031f8 pre-rebase-20261105` 对新 `git diff 7e86299d HEAD`，只比增删行、不比上下文），本线改过的 **50 个文件里 49 个补丁逐行相同**，唯一不同的是 `docs/ONBOARDING_PLAN.md`，差的就是那一行的编号 A54 与 A64 ⇒ 重排没有改掉这条线的任何一处代码。**三处如实登记**：① **两笔提交的信息里还写着「A54」**（`d41f095d` 与 `23f61ec4` 的主题），改要逐笔 reword，本地未 push 所以不改，编号事实以台账为准；② 上一行 §0 末九那条「与后端折族的边界对一次」的 24 处标点残留与 `en` 那一处残留**没有重测**（`HanReview.jsx` 与 `lib/server/langRuns.js` 两个文件都不在远端改动清单里，补丁逐行相同 ⇒ 数照旧可用，我按补丁相等认定，没有重跑那条对跑）；③ §5 那条既有 500（`auto_base_lang` 那个门读块外 `voiceReg`）在**新基线 `7e86299d` 上同样在**（依据同上：那一段补丁逐行相同；我没有真跑那条请求）。**这条重排带出两句要 Owner 知道的新事实**（不改任何决策，只登记）：① 远端 A59 已经把五类可选能力收进向导第 4 步同一个可折叠区（`OptionalCapabilities.jsx`，默认展开），⇒ 待办「向导 SECTIONS 收 language / pron 两格」从此有了明确的落点：是那个区的第六、第七类，不再另起一区；② 远端 A60 定的口径是「名片填的是参数从 CLI 哪个开关进去，`wav` / `GPU0` 这类运行时值归前端下拉」，而它同时把 `output_formats` 留作**能力白名单**、允许值由扫描那个开关的 argparse `choices` 派生、手填时默认 `['wav']` ⇒ 这一条正好落在待 Owner 再定的 `pron.inline_template` 归名片还是归前端那一问（§7 第 13 条）的旁边，是远端先例，不是我的推。「先不push」未撤销（这条线只在我这台树上，重排同样没推）。⛔ 两道合并门仍未过，真机那道 Owner 本轮明确往后放；界面走查这一栏现在多了一件要看的东西：远端把合成页动了（`GenerateTab.jsx` +62、`AdvancedParamsPanel.jsx` 新、`DeviceSelect.jsx` 新），与本线的语言栏、框选、最终预览同住一页 |
| 2026-11-05 这一轮末十一（Owner 定「你的语言现在也可以收进可选能力了，后面你负责的所有外围都可以收入可选能力了」⇒ 语种与读音两格收进向导第 4 步那一区） | **落点**：远端 A59 那个区 [tools/engine-wizard/editor/OptionalCapabilities.jsx](../tools/engine-wizard/editor/OptionalCapabilities.jsx) 原有五类，本刀语种是第六类、读音是第七类，不再另起一区；`fieldmeta.js` 的 SECTIONS 加 `language` 与 `pron` 两条（同 `capabilities` 组）。**顺带订正一条既有的过期数**：[tools/engine-wizard/core/fieldmeta.js:19](../tools/engine-wizard/core/fieldmeta.js) 文件头写「顶层段：17 个」，而 HEAD 上那个数组实测是 **19** 条（远端加过两格没回头数），本刀加两格后是 **21**，注释按实测改成 21 [实测 2026-11-05：`require` 出来数 `SECTIONS.length`]。**语种那一格一次落四处**（这一条按 [lib/engines/host.py](../lib/engines/host.py) 读出来的投递链写，不是猜的）：`maps.text_lang`（语言栏的值只会按这一格发出去）+ `language.param`（不与前者逐字相同 ⇒ 名片加载当场抛，[lib/engines/profile/languages.js:64-70](../lib/engines/profile/languages.js)）+ `params.call_time`（宿主白名单是 `known`，等于 `CORE_KEYS` 并上 `call_time` 与 `load_time`（[lib/engines/host.py:1231](../lib/engines/host.py#L1231)），而那份 `CORE_KEYS`（:1053）不含 `text_lang` ⇒ 不在白名单的键带过去是 **400**，不是静默丢）+ CLI 形态下 `call.args[<名>]` 的形状（无形状时宿主拼命令线当场 raise，[lib/engines/host.py:315-319](../lib/engines/host.py#L315)；取值来自 :1003 那一句 `call_params`）。**开关那一格只在 `call.kind === 'cli'` 渲染**：python 形态按同名 kwargs 塞（:638），那种名片里 `call.args` 不是合法键 [读码]。**不替名片作者猜起点**（子 Agent 第一版被退回，就地记原因）：它给两格各摆一个「+ 语种 / + 读音」起点按钮并各猜一个初值（参数名猜 `text_lang`、投递方式猜 `modes:['overrides']`），且把两格藏到声明之后才渲染 ⇒ 与 `languages.js` / `pron.js` 文件里那句「平台不替引擎编」相反，且猜出来的那份是能直接保存的名片。改成：参数名那一格永远渲染空行（`wz-unset` + placeholder，敲进去才长出 `language` 段），三个投递方式永远渲染且都不勾（勾第一个才长出 `pron.modes`），两个起点按钮删掉；取值范围/默认值/内联模板/记法四块仍按各自的前置条件才出现。**本刀自己踩出来的一条形状问题（改在自己这一格）**：`declareLang` 照 `declareArg` 抄，无条件跟着写 `params.call_time` ⇒ 新版参数表的名片被补出一个旧字段 `params`，平台抛 `ENGINE_MANIFEST_INVALID_VALUE`「同时写了新版 parameters 和旧字段 params。参数只能声明一次，不能保留两份会漂移的事实。」（[lib/engines/parameterDeclaration.js:47-49](../lib/engines/parameterDeclaration.js#L47)）[实测 2026-11-05：把那份组合送进 `deriveParameterViews` 抛的就是这一句]。向导新 scaffold 出来的引擎给的都是 `parameters[]`，所以填语种那格就交出整份无效名片。改法：白名单那一处按名片形状分岔（`!Array.isArray(cur.parameters)` 才写），新版名片改为在界面上指路「去参数面板把那个键声明成调用时换的参数」，各补一条守卫（源码钉子 + jsdom 真渲染）。**顺带量出的既有缺陷（不在本刀范围，动哪一刀归 Owner）**：同一区里远端那三格用的也是无条件的 `declareArg`（[tools/engine-wizard/editor/OptionalCapabilities.jsx:25-32](../tools/engine-wizard/editor/OptionalCapabilities.jsx#L25)），它既不分名片形状也不分 `call.kind` ⇒ **[实测 2026-11-05，临时脚本在 `$TEMP` 未提交，跑真组件与真 DOM]** `{parameters:[…]}` 的名片里填 `--dev` ⇒ 名片多出 `params:{call_time:['device']}` 与 `call.args.device`；填 `--emo` ⇒ `call_time:['audio_ref']`；点「添加输出格式」⇒ `call_time:['format']` 加 `output_formats:['wav']`；`call.kind:'python'` 那型填设备开关同样写出 `call.args.device`。另两格不受牵连 [实测]：参考文本只写 `call.bind.ref_text`、多权重位只写 `weights[]`，都不碰 `params`。**验收数字我自己跑的**：`optionalCapabilitiesWiring` **15** 条 + `optionalCapabilitiesRender` **17** 条 = 32 全绿（本刀之前是 7 与 8）；向导其余五份（`optionalCopy` / `editorModuleShape` / `manifestLayout` / `wizardBuild` / `styleguard`）**53** 条全绿；`lib/toneGuard` + `web/src/toneGuard` **5** 条绿；`tools/guard_han_text_arg.cjs` OK；全量 **3633 条 / 3535 绿 / 31 红 / 67 跳过**，较 §0 末十 那版 3616 / 3518 / 31 / 67 是 **+17 条全绿**（两格带出的 15 条 + 新版形状那 2 条），红的 31 条**逐名与基线一致（diff 为空）** [实测]。**中途我自己红过一次**：那版全量是 32 红，多出来的一条是 `lib/toneGuard` 拦下我写在 JSX 注释里的口语「这一块」，改成「记法那一块」后才回到 31，这条留在台账上不抹。**这一刀的欠账**：① 语种只覆盖调用期，启动期那一型（`params.load_time`）今天只有一句指路、没有 UI，与 §1.2 那张相位表对齐后要做的是另一格；② `pron.inline_template` 取消勾选再勾上给的是空模板、不保留上一次的残值，要不要保留属 #94 那句待再定；③ `language.choices` 的 `label` 只被保留、不能在界面上编辑；④ 契约文档（#82）里 `language` / `pron` 两节还没写，而向导已经能填了 ⇒ 填了没文档；⑤ ⛔ 两道合并门都没过，浏览器界面走查这一栏又多了这一区两格，本机没装根依赖（`npm install` 那句还没点头）⇒ 走查做不了，只有 jsdom 渲染守卫与源码钉子。「先不push」未撤销；笔数按 SHA 数（`git rev-list --count 7e88ffe7~1..<本笔 SHA>`），不写序数 |
| 2026-11-05 这一轮末十二（Owner 开的新活：「现在你要打通的是多权重位的问题…fishaudio有3个权重位，第一个权重位我们应该配对好了，但是另外两个怎么进入资产，资产怎管理，怎么映射到下拉框」；口径「你不需要管他是什么，底模应该是虚拟资产，不可编辑，但是不意味着底模不需要被管理，不然万一fish-audio推出微调服务，你没有地方能够承接住微调出来的资产」⇒ 不按引擎逐个定语义，平台留着能承接微调产物的位置） | **两条我自己报出去的前提被读盘证伪，先订正**：① 「fish 名片有 3 个权重位」错 [实测 2026-11-05 读 `D:/Project/tts_broker_openai_compat/engines/fish-audio/manifest.json`]：`weights` 只有 **1** 位 `{name:"checkpoint", applies_at:"launch"}`，`params.call_time` 与 `load_time` 都是 `[]`，没有 `param_keys`，`call.kind = "python"`，`call.init_args = {checkpoints:"{checkpoints}", device:"cpu", model_family:"s2"}` ⇒ Owner 说的三份在上游命令行上（`--llama-checkpoint-path` 目录 / `--decoder-checkpoint-path` 单文件 codec.pth / `--decoder-config-name` 一个配置名字符串，不是路径），名片里今天只接住了第一份。② 「`ENGINE_TOO_MANY_LAUNCH_SLOTS` 今天挡住 fish」也错：它只有一位，压根不触发；而这份名片**还没进 git**（`git ls-files engines/` 只有 `_TEMPLATE` 与 `gpt-sovits`）⇒ 讨论落点只能按读盘那份，不能按仓里那份。**撞上远端一条已定的边界（归 Owner 点一句，我不擅自改别人那条）**：共享台账 **A61**（远端 `d9b4a5f9`，已随 dev `49223306`）末尾写的是「⚠ 边界不变：多个 `launch` 位仍被 `ENGINE_TOO_MANY_LAUNCH_SLOTS` 拦；FishAudio 那类三份构造期权重走 `call` 位（每位一个 `--weightN`），不走三个 launch 位」。按今天读到的宿主代码，这条对 fish 那份名片不成立 [读码]：python 形态的 `call` 位是**每次调用**把 `call_params` 当 kwargs 塞进 `synthesize`（[lib/engines/host.py:641](../lib/engines/host.py#L641)，白名单在 [lib/engines/host.py:1006](../lib/engines/host.py#L1006)），而这三份权重是**构造期**吃进去的（`init_args`），上游那三个开关只在 server 启动时读 ⇒ 把 fish 的三份都写成 `call` 位，平台发的是上游不接受的关键字，而不是换掉权重。共享台账 **B1** 那一行本来就写着 `MAX_LAUNCH_SLOTS = 1` **已定位未修**、拒绝发生在第一次合成而不是装引擎时。⇒ 解除不解除这道锁是与 A61 那句「边界不变」方向相反的一步，要 Owner 点一句；我这一刀的刀序按「解除」准备，但不先动它。**本刀（刀1）落点 `ec6540ba`**：占位符的**词法**在四处各写一遍 `/\{([a-z_]+)\}/`（[lib/engines/launchPlan.js](../lib/engines/launchPlan.js)、[lib/engines/checkpoints.js](../lib/engines/checkpoints.js)、[lib/engines/profile/models.js](../lib/engines/profile/models.js)、[lib/engines/host.py](../lib/engines/host.py)）。字符集只认小写字母和下划线时 `{model_1}`、`{s2-pro}`、`{weights.checkpoint}` 连匹配都匹配不上 ⇒ 字面量原样送到引擎命令行或 `init_args`，表现是引擎报一句某个路径不存在，没有任何一步说这是名片写错了。`model_1` 不是假想写法：名片写 `weights: 2`，[lib/assets/modelLayout.js:112](../lib/assets/modelLayout.js#L112) 生成的位名就是它 —— 多权重位正是这件事要的。新建 [lib/engines/placeholder.js](../lib/engines/placeholder.js) 只放一条词法 `/\{([^{}]+)\}/g`，JS 那三处 require 它；host.py 那份是必须同字符集的镜像，由 `placeholder.node.test.js` 抽 host.py 源码比字面钉住。**名字表仍各写各的**（launchPlan 六个 / models.js 三个 / host.py 另外认 `{engine_python}`），三张表不该绑在一起改；`{engine_python}` 险被我并进共用表，查实它只由 host.py 展开，故只共用词法。`checkpoints.js` 的 `fillPlaceholders` 认不出的名字照旧原样留着：它填的是名片 `source.command`，那张表在 parse 时已被 `models.js` 校验过，不是报错的地方。**验收数字全在本树上重测**：全量 **3639 / 3540 / 31 红 / 68 跳过**（基线 3633 / 3535 / 31 / 67，差的就是本刀加的 6 条：5 绿 + hostEnginePython 那条本机无 `python` 而 skip），红的 31 条**逐名与基线一致（diff 为空）** [实测]；`lib/engines/` **794 / 772 / 0 / 22**；`lib/assets/` + `lib/cache/` **102 / 102 / 0 / 0**；`commentDiscipline` + `toneGuard` **6 / 6**。**中途我自己红过一次**：首跑 32 红，多的是 `commentDiscipline` 拦下我写在 placeholder.js 注释里的「裁定」，另把四处「裁判 / 旧词法」这类变更叙述改成技术陈述后回到 31，这条留在台账上不抹。**本线重排后的刀序（刀1 已落，其余未开工）**：**刀2** 每个 launch 位一条真正的送法（每位一个 token、解除 `residency.js:76 MAX_LAUNCH_SLOTS` 与 supervisor 那道 `slots.length === 1`、「位有名字但模板里没地方」要报错）—— 等 Owner 对 A61 那句表态；**刀3** 把拒绝提前到装引擎/接入检查那一刻（今天 registry / profile / 向导 save 三处都不拦）；**刀4** 权重进资产的**写路径**（承接微调产物；今天除训练 finalize 外零写手、`lib/routes/assets/**` 没有任何能把权重放进资产的端点）—— 这一条是 Owner「底模要被管理」那句的正身；**刀5** 底模部件清单与分片齐全性判据 + fish 名片 `models.required` 改正（现写 `required:["s2-pro"]` 而 `source.command` 平铺下载到 `{checkpoints}`，判据与落点互相矛盾；盘上 `checkpoints/` 一层有 codec.pth 1.87 GB 等 7 项、**0 个 .safetensors、无 s2-pro 子目录** [实测读盘]）；**刀6** 目录型位的文件身份（今天只有 `stat:路径:size:mtime`，仓内无条目级身份）；**刀7** 界面：空候选的位仍要画（[web/src/components/generate/ModelPickRow.jsx:40](../web/src/components/generate/ModelPickRow.jsx#L40) 整列消失，与声明不一致）与 N 位下拉接线。**与待审栈的关系**：我原先列的「指纹按位通用」那一刀和 PR #29（`refactor/periphery-cut2b-fingerprint-slots`）重复，已取消、不重做；刀6 与其部分重叠，等它合入还是叠在栈上再定。**两道合并门都没过**（真机 GSV 出声那条 Owner 明确往后放；浏览器走查这条还欠 #83 那一栏，根依赖没装）；「先不push」未撤销，本笔起共 **30 笔**（`git rev-list --count 7e88ffe7~1..HEAD` [实测]） |

| 2026-11-13 这一轮末十三（Owner 重定外围边界，并答了三句：底模分层归名片 / 微调产物落盘按引擎隔离 / 「平台自带候选」要讲清楚） | **边界（Owner 原话）**：「我们是要把外围拆出来，相当于以前的什么资产管理，compare refs这些拆给其他接进来的引擎做的。靠名片接进来…名片只填能力和前端对应的位置，而且理论上和你负责的这些抽象层其实是没有重叠的」＋「外围依赖的是引擎的发声能力而不应该是引擎自己的能力」＋「最难的语言，我是不是已经给你解决了？现在你只需要找猫画虎…尤其是语言部分需要你好好借鉴一下思路（和名片联动）」。**按这句量出来的唯一漏点**：`applies_at`（启动层的事实）被前端 **4 个函数**读着 —— `slotsOf`（[web/src/lib/modelPickers.pure.js:20](../web/src/lib/modelPickers.pure.js#L20)）、`launchWeightsToSend`（:145）、`anySlotSwitchable`（:173）、`slotsNeedingRelaunch`（:178）[实测 2026-11-13：grep 该文件 `applies_at` 6 处命中，其中 2 处是注释]。**我上一版说 5 处，订正成 4 处**。切法：外围只读 `name` / `label`（能力＋界面位置），`param` / `applies_at` 的分流与「要不要重启」搬后端，前端收一个布尔＋一句后端写好的提示（照 `model_notes` 那个形状，[web/src/components/generate/ModelPickRow.jsx:73](../web/src/components/generate/ModelPickRow.jsx#L73) 已写着「整句由后端生成，前端不判断也不拼话」）。**照猫画虎：语言那套抽成五条决策，外围三条违反、两条已同形** [读码 2026-11-13]：① 声明与投递分家＋装机交叉校验（[lib/engines/profile/languages.js:33](../lib/engines/profile/languages.js#L33)「这一格只管界面，管不到请求体」、:64-70 `param === maps.text_lang`）⇒ 外围 ❌ `weights[]` 一格里 `name`/`label`（界面位置）、`param`/`applies_at`（投递）、磁盘目录名（baseModels.js:75）三个身份一个键，无交叉校验；② 平台行为那一档由平台接进候选（[web/src/lib/engines.js:77-90](../web/src/lib/engines.js#L77) `withNoSetChoice`）⇒ 外围 ❌ 模型位没有对应物；③ 整句后端给 ⇒ 外围 ❌ 重启提示前端自己算；④ 缺省即不存在 ⇒ ✅ 已同形（baseModels.js:46「这台引擎不需要用户选模型：合法」）；⑤ 三态别糊成两态 ⇒ ✅ 已同形（[lib/engines/checkpoints.js:56-64](../lib/engines/checkpoints.js#L56) `ready` true/false/null）。**Owner 三句表态**：**① 底模分层归名片**（我问「① 名片每位一格底模子目录名 ② 平台按位名分层写成契约约定」，Owner「我也倾向于1」）⇒ 每位一格，默认位名、可自定义名字不可自定义位置（与 Owner 先前给权重位那格的口径同形）。今天那条分层是平台自己拼的：[lib/assets/baseModels.js:75](../lib/assets/baseModels.js#L75) `path.join(ckDir, s.name)`，:83 只在 `slots.length === 1` 时允许整目录当那一个候选；而启动回落拼的是同一条（[lib/engines/launchPlan.js:69-71](../lib/engines/launchPlan.js#L69)）⇒ **同一个事实两处写**，改成一处定义两边读，交叉校验照 `language.param === maps.text_lang` 的形状。**② 微调产物「落盘，应该按引擎隔离」** ⇒ 走既有角色资产路径 `assets/<角色>/models/<引擎id>/<位名>/`（[modelPickers.pure.js:4](../web/src/lib/modelPickers.pure.js#L4)，后端 `modelLayout.js` 同源），`<引擎id>` 那一层就是隔离，不新造目录；底模侧只放引擎官方那一份、保持只读虚拟。厂商微调产物与用户自训产物因此走同一条写路径与同一套齐全性判据，平台不问它是谁训的（baseModels.js:3「不问那是谁训的、怎么训的」已是这个立场）。**③「平台自带候选」Owner 不懂，讲清楚后它不是新东西**：底模那个虚拟资产已经有了 —— `__base__` 在 [lib/routes/assets/models.js:104-119](../lib/routes/assets/models.js#L104) 现合成并 `unshift` 到清单最前，注释写「它在每台引擎的下拉里都该出现（底模是全局的，跟角色无关）」。我要的是 No Set 的**同构物**「这一位不指定」＝这一位的值这次不送：启动位不送 ⇒ launchPlan.js:69-71 回落到 `<底模目录>/<位名>`（正好是 ① 那一格）；调用位不送 ⇒ 引擎自己的默认。它碰到两处今天的行为：`voicesForEngine` 的 `need.every`（:86，音色要在每位上都有自己的模型才出现）、`ModelPickRow.jsx:40` 的「空组整栏不画」。**⚠️ 这一处我连着错了两轮，方向相反，两轮的错话都留在下面不抹**：第一版写成「两条硬拦路，这一档一做它们自己就化了」；Owner 问「你确定是硬拦路？为什么？」，我读到守卫 [web/src/lib/modelPickers.node.test.js:360](../web/src/lib/modelPickers.node.test.js#L360)（测试名「⛔ 只有一半模型的角色不列（半个模型是特殊需求，不在这里照顾）」，夹具 bob 就是只有一个位那一份，:346、:350）就把定性改成「不是漏洞，是已判过的决策，我错了」；Owner 再一句「**哪怕只训练一半，资产也是有位置的，训练不是还有继续的 refine 吗？**」⇒ **第二轮那次订正才是错的：我读到一条守卫就把它的「理由」当成事实，没去核那个理由在产品里成不成立** [读码 2026-11-13]。「半个模型」不是特殊需求，是产品自己会产出的正常态，三条入口：① **refine 默认就只精调一步**（[lib/routes/assets/refine.js:59](../lib/routes/assets/refine.js#L59) `refinement_type` 默认 `"s2"`，:56-66 注释「S1 与 S2 互相独立，可以只精调其中一步」），而 :283-303 明写**被复用的那一步创建时就落盘、被精调的那一步刻意不复制**（「它要产出新的 checkpoint」）⇒ 派生资产从创建到 finalize 之间只有一位有产物，训练失败或中断就停在那个状态；② **常规训练也能只练一步**（[lib/routes/training.js:36](../lib/routes/training.js#L36) `train_s1` / `train_s2` 各自可关、[lib/training/steps/train.js:478-479](../lib/training/steps/train.js#L478) 两步独立），这条路 finalize + promote 都跑 ⇒ 只练了 S2 的资产**会被正常注册进 voices.json**（[lib/training/steps/promote.js:125-168](../lib/training/steps/promote.js#L125)），然后被 `voicesForEngine` 整个滤掉；③ **扫描器把「缺哪一步」当成可修复的正常健康态**（[lib/assetScanner/plan.js:100](../lib/assetScanner/plan.js#L100) `health:"Missing Models"` + `suggested_stages` 按 `!Mg` / `!Ms` 各自补那一步，:86 注释「两步训练彼此独立」；[lib/assetScanner/scan.js:345](../lib/assetScanner/scan.js#L345)「问的是训练管线的两个阶段各自出货了没」）⇒ 产品自己的修复流程就假设一个角色可以只有一步的产物。**「资产有位置」这一句在代码里是明写的**：[lib/assets/slotResolve.js:39](../lib/assets/slotResolve.js#L39) 与 [lib/assets/baseModels.js:39](../lib/assets/baseModels.js#L39) 两处都写「**位在但空 ⇒ 值是 []，不是缺键（界面要能分开这两件事）**」⇒ 后端刻意把「位不存在」与「位在但空」分成两态，前端 `voicesForEngine` 把整个角色丢掉，**后端分好的两态被前端糊成一态**，正是语言那套「三态别糊成两态」的纪律 —— 我上面那张对照表把这一条列成 ✅ 已同形，那一格也跟着错了。**定性回到第一版，但根据换了**：它确实是拦路，而且不是「有人判过所以不该动」，是**那条决策的前提与产品三条入口冲突**，该重开；重开要连那条守卫一起改（bob 那一条从「不列」改成「列，缺的那位按空位处理」）。机制链条（第一版就读对的）：`voiceOptions` 就是 Voice 下拉的数据源（[web/src/components/generate/GenerateTab.jsx:198-200](../web/src/components/generate/GenerateTab.jsx#L198) → :763），`need.every`（modelPickers.pure.js:86）失败 ⇒ 角色不在下拉里，:204-208 那个 effect 还会把已选中的它重置成第一条；范围只筛下拉不筛 `voices` 本身（:196 注释明写「使用其他音色的参考音频」仍挑得到），全仓只有 GenerateTab 用 `voicesForEngine`，Compare / Flow 不经过它。**我上一版写的「前提在 GSV 上基本不可达（训练 finalize 两份都写）」也撤回**：finalize 两份都写说的是**两步都练**那一条路（[lib/training/steps/finalize.js:117](../lib/training/steps/finalize.js#L117) gpt、:123-143 sovits，两处都以源目录存在为前提），只练一步时另一份的源目录不存在 ⇒ 那一位就是空的。第二处（`ModelPickRow.jsx:40` 空组整栏不画）**没有守卫钉着**（`web/src` 全部 `.node.test.js` 对 `groups.length` / `ModelPickRow` 零命中 [实测 2026-11-13 grep]），与组件头那句「下拉有几个…全部由引擎名片决定」不一致；它与上面那一处是同一个病的两个出口（后端给了「位在但空」，前端一处丢角色、一处丢整栏），不是两件不相干的事。**它不是跨资产混搭**：底模那一组今天只在音色选 Base model 时出现（`candidatesForSlot` :53 `if (a.voiceId !== voiceId) continue`），这一档不动它；「Alice 的 GPT ＋ 底模的 SoVITS」是另一件事（Compare 那侧允许并打 ⚠ 提示，见 `docs/CHANGELOG.md:174`），要不要进 Generate 归 Owner，不是这一档的前提。**两处过期注释，登记不动** [实测 2026-11-13 grep]：① [web/src/components/generate/GenerateBits.jsx:20-22](../web/src/components/generate/GenerateBits.jsx#L20) 那段「Cross-asset model source picker (issue #3)…A's GPT + B's SoVITS」是**孤儿注释**，全 `web/src` 只此一处命中，那个组件不在了（它下面紧接的是 `SeedBadge`）；② `ModelPickRow.jsx:37` 写「每个下拉按角色分组，底模那一组排在最前」，而数据层只给一组 ⇒ 那句话今天只在选 Base model 时成立，:46-52 的 `optgroup` 与 `candidatesForSlot` :63 的 builtin 排前都是那个被撤掉的混搭选择器留下的壳。**撤回一条我自己报过的论据**：[lib/paths/models.js](../lib/paths/models.js) 里那堆 GSV 目录名与字面文件名**没有生产调用方**，只有守卫测试引用（[lib/training/pipelineIdentity.node.test.js:76](../lib/training/pipelineIdentity.node.test.js#L76) 明确把它归 A4）⇒ 我上一版拿它当「平台硬编码引擎知识」的活证据是错的，撤。活的外围（`lib/assets/`、`modelPickers.pure.js`、`ModelPickRow.jsx`）零引擎名。**本轮代码一行没动**（Owner「具体细节和我讨论就行了」）；三句已定，下一步按「外围只读 name/label ＋ 平台接『这一位不指定』＋ 整句后端给」切成可独立回滚的几刀，等一句开工。⛔ 两道合并门仍未过；「先不push」未撤销 |

| 2026-11-13 这一轮末十四（Owner 问「那所以还有什么有问题的地方吗？」⇒ 按同一类病把外围扫一遍，只报不动代码） | **① 最重的一处，而且是活的：配方分发那条路仍在平台路由里写死 GSV 的参数名**。[lib/routes/synthesis.js:187-196](../lib/routes/synthesis.js#L187)，`:195` 是 `if (label === "gpt_ckpt") slotPicks.gpt_model = rm.path; else slotPicks.sovits_model = rm.path;`。同一个函数 `:101-102` 的注释写着「平台不认识 gpt / sovits 这两个词」，另一条分支 `:253-259` 也已经全从名片来（`pickSlotWeights`，[lib/assets/slotPicks.js:9-19](../lib/assets/slotPicks.js#L9) 只读 `weight_slots[].name/param`）。**分支界量过**：配方支 `:130-213`、整音色支 `:214-272` ⇒ `pickSlotWeights` 只在整音色那一支跑，**配方支的 `slotPicks` 唯一来源就是 `:195` 那两行**（`:103` 起是空对象，`:332` 直接 spread 进 `cfg`）。后果：一台三位引擎的配方，钉住的权重按 `gpt_model` / `sovits_model` 两个键发出去，那台名片声明的 `param` 一个也收不到，多出来的两个键没人读 ⇒ 静默。GSV 今天不出事只因为它的 `param` 恰好就叫这两个名字 —— 正是「照猫画虎」把猫的名字抄进了平台。与末十三撤掉的 [lib/paths/models.js](../lib/paths/models.js)（无生产调用方）不同，这一处在活路由上。**② Broker「换模型」面板静默截断到两个位**：[web/src/components/broker/RecipeModelRebind.jsx:105-106](../web/src/components/broker/RecipeModelRebind.jsx#L105) 与 `:125-126` 都是 `const [s0, s1] = slots`，`:208` 第二栏只在 `slotNames.length > 1` 时画，`:143` 的 body 只有 `gpt_ckpt` / `sovits_pth`。第三位既不画也不存，界面上没有一句话；与它自己 `:54-59`「前端不猜引擎有哪些位，后端给什么位就渲染什么位」正面冲突，而「静默是最难查的一种坏法」是 [ModelPickRow.jsx:71](../web/src/components/generate/ModelPickRow.jsx#L71) 自己写下的判据。**① 与 ② 同一个根**：配方顶层格式只有两个权重字段（`:103-104` 自己写着「格式这轮不动」）⇒ 待 Owner 一句：要不要把它改成按位的一张表；不改格式就只能修「按名片 `param` 发」那一半，第三位仍钉不住。**③ `engineOfRecipe` 返回 null ⇒ 两个下拉全空且无解释**：`:74-75` 注释「找不到就 null，让调用方说人话」，但 `load()`(`:93-115`) 与 `onVoiceChange()`(`:119-133`) 都不写 `error`，`setError`/`setMsg` 只出现在 `save()` 里（`:141`、`:154`，渲染在 `:229-230`）⇒ 那句人话不存在。钉住的文件不属于该角色任何已知模型时（项目外路径、跨角色混搭、换过引擎）就撞，界面看起来只是「这个音色没模型」。**④ 三处注释声称「底模 ∪ 角色」而代码只给一个角色**：[GenerateTab.jsx:179](../web/src/components/generate/GenerateTab.jsx#L179)（∪ 那句）、`:187`（「底模那一组永远在最前」）、[ModelPickRow.jsx:37](../web/src/components/generate/ModelPickRow.jsx#L37)；`candidatesForSlot` 在 [modelPickers.pure.js:53](../web/src/lib/modelPickers.pure.js#L53) 按 `voiceId` 过滤 ⇒ 底模那一组只在选中底模自己时出现。**行为是已定的**（`:180-181`「候选只在当前角色里挑：挑别人的权重会把参考音频一起带走」），错的是注释不是行为，所以这一条按「注释与代码不一致」记，不当缺陷改。另 [GenerateBits.jsx:20-22](../web/src/components/generate/GenerateBits.jsx#L20) 一条孤儿注释描述一个跨资产模型选择器（写着 issue #3、「A 的 GPT + B 的 SoVITS」），全仓没有那个组件。**⑤ 两个死导出**：`assetIdFromModelPath`（[modelPickers.pure.js:26](../web/src/lib/modelPickers.pure.js#L26)，[web/src/lib/models.js:16](../web/src/lib/models.js#L16) 再导出）与 `ownerOfPath`(`:36`) 全仓只有 3 个文件命中（自身、再导出、测试），**无生产消费方**；且那条正则认不出 `whole_dir` 型候选路径（[lib/assets/slotResolve.js:85](../lib/assets/slotResolve.js#L85) 给的是 `assets/<voice>/models/<engine>`，位下面没有文件那一层），[modelPickers.node.test.js:144](../web/src/lib/modelPickers.node.test.js#L144) 把这个「认不出」钉成了预期。**⑥ 查过且干净的四处**（同一类病没得）：`itemLabel` 的三态(`:106-110`)、`incompleteItems` 只收 `false`（GenerateTab:272-274）、`reconcileSelection` 落 `''` 且被两个发送函数跳过、`requires_reference_audio` 已改名片驱动（synthesis.js:176-186）。**⑦「位在但空」被前端糊掉那一处不重复记**（末十三 Owner 纠正我的那条），已在任务「多权重位刀7」。**本轮代码一行没动**（Owner「具体细节和我讨论就行了」）；①②③⑤ 各登记成任务，④ 归注释清理。⛔ 两道合并门仍未过；「先不push」未撤销 |

| 2026-11-13 这一轮末十五（Owner 逐条答了末十四那五处，并问「你看看要不要rebase一下吧」） | **Owner 五条原话**：① 「这个地方相当于资产那里写死了GSV是吗？这也是有办法解决的，估计也得从名片入手，你参考我们语言的解决方案」② 「Broker理论上依靠的是recipe，更不可能靠模型本身了，现在recipe可能需要升级为那个引擎怎么调用，尽可能做到只输入text就输出那种」③ 「没听明白」④ 「底模永远放在最前面是对的，但是我没听懂你说的是什么意思」⑤ 「可以没听懂，这个是写错了吗？」。**① 定性订正（我上一轮说得不够准）**：写死的**不在资产那一侧** —— `lib/assets/` 今天零引擎名，[lib/assets/slotPicks.js:9-19](../lib/assets/slotPicks.js#L9) 已经全从名片读 `weight_slots[].name/param`；写死的是**「配方钉住的那份权重怎么发出去」**这一段（synthesis.js 配方支 `:195`）。照语言那套搬过来的同构解法：语言是「顶层 `language` 段只管界面、`maps.text_lang` 决定发不发、安装期交叉校验 `language.param === maps.text_lang`」⇒ 权重是「配方按**位名**存（位名来自名片声明）、发的时候按 `weight_slots[].param` 挂键、存配方/装引擎时校验位名在名片上且那个 param 真发得出去」（后者正是 §7 第 3 条缺的那半边）。**② Owner 这一句不是新方向，是 v4 已经写下却没做完的意图**：[lib/recipeStore.js:10-13](../lib/recipeStore.js#L10) 原文「schema_version 4：配方成为闭合的调用目标，**除 text 外什么都不缺**，包括去哪台引擎」；`engine_id` 已在顶层（`:360`，校验 `:270-276`，空串由调用层报 RECIPE_NO_ENGINE）、`engine_params` 已按引擎分格原样存（`:303-314`）、[lib/recipeView.js:30-79](../lib/recipeView.js#L30) 的 `toV4` 已把旧配方读成 v4 且**不猜引擎**（`:4-5`「平台替一条不完整的数据挑一台引擎，挑错了症状是『声音不对』而不是任何一句报错」）。**缺的就是权重那一格还挂在顶层、还叫 GSV 的名字**。顺带量出顶层一共挂着**四个**引擎形状的字段：`gpt_ckpt` / `sovits_pth`（`:367-368`）与 `emotion_ref` / `emo_vector`（`:371-373`，IndexTTS 的词）；后两个**全仓没有读者**（`lib/` 只有 recipeStore 自己写 + 一条测试，`web/src` 零命中 [实测 2026-11-13]），而合成那一支的引擎旋钮循环读的是 `flatParams(v4)`（synthesis.js:315-326），顶层这两个键根本进不去 ⇒ 存了也发不出。**Broker 靠 recipe 不靠模型**这条裁决直接判了 `engineOfRecipe`（RecipeModelRebind.jsx:76-87，从钉住的文件路径反查引擎）死刑：改读 `recipe.engine_id`；老配方 `engine_id` 为空时不反查、不回落第一台，按语言那条「缺省即不存在 + 整句后端给」说人话并让用户选一次写回。**④ 我上一轮的定性错了，订正**：末十四 ④ 我写「行为是已定的，错的是注释」——**不成立**。[lib/server/assets.js:95-104](../lib/server/assets.js#L95) 的 `baseVoiceMeta()` 是 `references: []`、`segment_total: 0` ⇒ **底模这个虚拟角色没有参考音频**，所以「挑别人的权重会把参考音频一起带走」（GenerateTab.jsx:180-181）那条理由**对底模不成立**；而 [modelPickers.pure.js:53](../web/src/lib/modelPickers.pure.js#L53) 的 `if (a.voiceId !== voiceId) continue` 把底模和用户角色一起筛掉了，`:63` 那个「builtin 排最前」的排序因此**永远只有一个组可排**。⇒ 注释里的「底模 ∪ 当前角色」是设计，代码漏了底模那一半，与 Owner「底模永远放在最前面是对的」一致。今天的具体后果：选中 Alice 时每一位的下拉只有 Alice 自己的权重，想要「Alice 的 GPT + 底模的 SoVITS」做不到；反过来「底模权重 + Alice 参考音频」今天有路（选底模当音色，再走另一个「使用其他音色的参考音频」入口，modelPickers.pure.js:68 那句注释指的就是它）。**待 Owner 一句**：选中某个角色时，每一位要不要把底模那一份也列在最前（参考音频仍是该角色的，不会被带走）。**⑤ 不是写错，是没人在用**：两个死导出无生产消费方；那条正则按它自己的定义（位目录下面还得有文件那一层）没错，但它认不出的 `whole_dir` 型候选路径今天真存在（slotResolve.js:85）⇒ 处置是删导出与那条守卫，不是改正则。**rebase 实测（Owner 问「要不要 rebase」）**：`origin/dev` 尖 `f7ba1e7e`，本线 **198 behind / 32 ahead**；改动文件我 66 / 远端 154，**交集 12 个**；`git merge-tree --write-tree`（不动工作树与任何 ref）试合 ⇒ **真冲突 5 个**：`docs/ONBOARDING_PLAN.md`（我这 32 笔里 **11 笔**碰它，是重复冲突的唯一来源，机械解）、`lib/engines/profile.node.test.js`、`tools/engine-wizard/editor/OptionalCapabilities.jsx`、那两个向导测试（**各只 1 笔碰**，一次性）；其余 7 个交集文件自动合干净（含 `lib/engines/profile/models.js`、`paramSchema.js`、`hostProfile.js`、`host.py`、`web/src/lib/engines.js`、`AssetsTab.jsx`）。**远端新增里与这条线直接相关的三件**：① `models.post_download` 新段 + `commandHasDestination`（把「command 里必须出现 `{checkpoints}`」放宽成「占位符或落点开关后跟相对路径」）—— 正是 Owner「最主要的就是应该根据下载的目录去找，去存」那一侧；② 同文件新增**第 4 个占位符词法器** `POST_TOKEN_RE = /\{([a-z_]+)\}/g` 与自己的白名单（含 `engine_python`）⇒ 任务「合并后必须补 reserved 名表」与「刀1 词法收口范围」待的就是这个，现在有了确切落点；③ **向导那个形状缺陷远端没修**：`declareArg` 被删了，但同样的「无条件写 `params.call_time` + `call.args`」摊成了 **5 处**（`setAudio` / `addAudio` / `dropAudio` / `setFormatFlag` / 运行设备那一格），仍**没有**按 `parameters[]` 与 `call.kind` 分岔 ⇒ 那条待表态在 dev 尖上照样成立，且从一处变成五处；另 dev 那份 `:104-107` 与 `:124-127` 是同一段注释重复贴了两遍。**dev 的框形状量到了**（「两格重挂」那一问的落点）：新增 `BOX` 常量与 `box(key, unset, children)`，输出格式 / 辅助参考音频 / 多权重位各占一个框；新增 seed 一格（`seedField.js`，三态必填、留空落 `"none"`）；「音频输入」改名「辅助参考音频」；多权重位默认摆出第 2 位空行（`withDraft`，空行不写进名片）⇒ 我那两格按同一 convention 各占一个框即可。**本轮代码一行没动**；rebase 是改写 32 笔本地提交的操作，计划与代价已报，等 Owner 一句开工（先打一个备份 ref 再动）。⛔ 两道合并门仍未过；「先不push」未撤销 |

| 2026-11-13 这一轮末十六（Owner 定了候选来源那一层：下拉不再按资产筛，列这台引擎的全部模型） | **Owner 原话**：「关于4，我们其实是预留了逃生口的，但是是针对GSV的，其他软件就不一定能做好，这个也是我比较纠结的点。不理解什么『选中某个角色时，每一位要不要把底模那一份也列在最前』现在有更通用的解法，就是也不管哪个assets了，你就管下拉框把这台引擎的全部模型展示出来，就不需要反向走『选底模当音色，再走「使用其他音色的参考音频」入口』。」⇒ **裁决**：每一位的候选 = 这台引擎在**所有资产**上的模型 ∪ 底模，按资产分组、底模那一组在最前；参考音频仍由音色下拉决定。**权重与参考音频从此解耦**，末十五 ④ 我问的那个窄问题（要不要把底模列在最前）被这个更通用的解法取代。**核出来的四件，都支持这一刀比想象中小**：**① 平台早就有同一个形状，权重下拉是唯一的例外**：[GenerateTab.jsx:219-236](../web/src/components/generate/GenerateTab.jsx#L219) 的 `knownModelPaths` 注释原文「平台已经扫到的所有模型文件，**不分位、不分引擎**」「这只是候选，不是限制」，供 `type:'path'` 的格子用。Owner 这一句等于让权重下拉与它一致，不是新造一套。**② 后端零改动**：[lib/services/synthesisService.js:143-149](../lib/services/synthesisService.js#L143) 把 `req.body[slot.param]` 原样写进 `cfg`，**没有任何归属校验**；[lib/routes/engines.js:266](../lib/routes/engines.js#L266) 把 `body.weights` 原样交给 `supervisor.ensure`。跨资产的权重今天就能发、能收，只是前端不列 ⇒ 这一刀全在前端候选那一层。**③ 音色下拉那个筛选整个不需要了**：`voicesForEngine`（[modelPickers.pure.js:70-91](../web/src/lib/modelPickers.pure.js#L70)）的存在理由是「这台引擎没有它的模型」，解耦之后这不再是隐藏一个角色的理由（权重可以从别处挑）⇒ **刀7（任务「位在但空要接住」）的前提消失**，不是放宽判据而是整段删掉，那条守卫（`modelPickers.node.test.js:360`「半个模型是特殊需求」）跟着作废。**④ 历史记录不会说错归属**：旧守卫（`modelPickers.node.test.js:99-101`）的理由是「同一份权重的第二个入口会让历史记录说『用的是 Alice』」，但 [lib/engines/weightSummary.js:21-38](../lib/engines/weightSummary.js#L21) 早就**按位记真实路径**进 meta（`param` 位读 `cfg[param]`、launch 位读 `cfg.launch_weights[位名]`，一个位不漏），所以用了 Bob 的权重就印 Bob 那份文件名，而音色那一栏印 Alice 是对的（参考音频确实是 Alice 的）⇒ 那条理由今天不成立。**我上一轮的删除建议撤回一半**：`ownerOfPath`（[modelPickers.pure.js:36-44](../web/src/lib/modelPickers.pure.js#L36)，按清单判归属、不按路径形状）正是「这一位用的是谁的权重」那句话要用的，[GenerateBits.jsx:20-22](../web/src/components/generate/GenerateBits.jsx#L20) 那条我判成孤儿的注释写的就是这件事（"Cross-asset model source picker (issue #3)… A's GPT + B's SoVITS"）⇒ 它们不是死代码，是**没建成的那一半的残留**，这一刀把它们接活。只有 `assetIdFromModelPath`（`:26`，那条认不出 `whole_dir` 的正则）仍可删：`ownerOfPath` 本来就不用它。**Owner 纠结的「逃生口是 GSV 形状的」，确切位置找到了**：[VoiceSidebar.jsx:95-96](../web/src/components/generate/VoiceSidebar.jsx#L95) 那句用户可见文案「参考音频取自 **SoVITS** 音色「X」（音色侧）」与 `:14` 注释「参考音频取自音色（SoVITS）那一侧」—— SoVITS＝音色侧是 GSV 的架构二分，别的引擎没有；而且 `mixedRef = rvid !== voice.id`（`:17`）配上 `refVoiceId = selectedVoice`（GenerateTab:239）⇒ **这一句今天永远不显示，是死分支**。解耦之后要换成引擎中立的说法（「这一位用的是「Bob」的权重；参考音频仍是「Alice」的」），且整句由后端给（照语言那条决策③），平台不需要知道哪一位是「音色侧」。`refVoiceId = selectedVoice` 这一行**保持不变但理由要换**：GenerateTab:389 那句「模型必属当前角色，refVoiceId 恒等于 selectedVoice」作废，换成「参考音频由音色下拉决定，权重由各位下拉决定」。**要连着改的守卫（钉的都是旧判决，不是修 bug）**：`modelPickers.node.test.js` 的 `:93`（候选只来自当前角色）、`:102`（底模不出现在别的角色下面）、`:129`（这个角色下没模型⇒空、不拿底模顶上）、`:355`、`:360`、`:372`、`:377`（音色下拉筛选那一组）；`:382`/`:387`（没写位/不知道引擎⇒不筛）与 `:150`（按清单判归属）保留。**⛔ 一个必须先说的边界（ sequencing）**：缓存指纹**按位**那一半不在本线上 —— 本线 [lib/cache/segmentCache.js:103-106](../lib/cache/segmentCache.js#L103) 仍写死 `weights: { gpt: fileIdentity(cfg.gpt_model), sovits: fileIdentity(cfg.sovits_model) }`；逐位那一份（`weightIdentities(profile, cfg)`，缺 `weight_slots` 当场抛）在 **`refactor/periphery-cut2b-fingerprint-slots`** 那条分支上 [实测 2026-11-13 `git show` 对过]。跨资产混搭之后「换了哪一位」必须逐位进指纹，否则命中旧音频且不报错（该文件头自己写着「缓存出错的后果不是慢，是返回一段错的音频」）⇒ **这一刀要与那条分支汇合，不能只在语言线上改前端**。建议顺序：先 rebase 到 dev 尖 + 汇合 cut2b，再动候选这一层。**本轮代码一行没动**。⛔ 两道合并门仍未过；「先不push」未撤销 |

| 2026-11-13 这一轮末十七（Owner 授权「可以，先rebase然后再实现」⇒ 本线重排到远端尖，逐笔重放并全量重测） | **重排基线**：`origin/dev` 在这一轮里自己往前走了两次（`f7ba1e7e` → `bad7ffc1` → `6fc4b004`），本次重排落在 **`bad7ffc1`**（开工那一刻的尖），本线 **33 笔**逐笔重放，重放后 `bad7ffc1...HEAD` = **0 落后 / 33 领先**（线性，无合并结）。重排前的状态打了备份 ref `refs/backup/language-field-prerebase-20261113`。**先前那条算术怀疑已证伪**：`HEAD...cut2b` 是 62/8 而 `HEAD...origin/dev` 是 32/199，差的 30 笔是 `bbb8b566`（cut2b 的基）到 `7e86299d`（本线的基）之间的远端提交，`bbb8b566` 是 `7e86299d` 的祖先 ⇒ **本线没有一笔已经在 dev 里**。**撞车 13 次、5 个文件**：共享台账 11 次（本线 11 笔台账提交各撞一次，都是同一处「表尾追加」）、向导三文件 1 次（[OptionalCapabilities.jsx](../tools/engine-wizard/editor/OptionalCapabilities.jsx) + 两份测试）、[lib/engines/profile.node.test.js](../lib/engines/profile.node.test.js) 1 次。**编号又挪了一次**：本线那行 A54 → A64 → 本次先落 A145，随后发现远端 `6fc4b004` 已经把 **A145** 占给「14 台真装实测」⇒ 本线两行改成 **A146（语种/读音）与 A147（多权重位第一步）**，A145 留空等下次重排把远端那行接进来。历史行里的 A54 / A64 是当时的编号，按「错话留在台账上不抹」不改写。**台账那 11 次是用一个带白名单的脚本解的**（只认本线那两行的标题签名，号段按远端现有最大号 +1 顺延，形状不符当场拒绝）：它拒过一次两行 incoming，正是那次拒绝暴露了 A145 已被远端占用。**验收数字（全部我自己重测，不取子 Agent 报的数）**：重排前全量 **3647 / 3546 pass / 32 fail / 69 skipped**；重排后按项目自己的跑法（并行）**4038 / 3907 / 38 / 93**；同一批文件串行跑 **4064 / 3919 / 36 / 109**。**38 条逐条对账 = 31 条重排前就红 + 5 条远端新增 + 2 条并行抖动**，另有 1 条重排前红的这次不红了（`/wizard/env/cancel` 那条，本身抖）。**5 条远端新增已证明与本线无关**：全在 `test/envIndexRetry.node.test.js`，该文件在 `7e86299d` 上**不存在**、是远端新加的，它只 require `core/envInstall.js`，而整个 `tools/engine-wizard/core/` 与远端只差两个文件（`fieldmeta.js` 与新增的 `langProbe.js`，都是本线的），`envInstall.js` 逐字相同；失败原因平台自己说了：`uv was not found (neither in the platform venv nor on PATH)`。**2 条抖动**（`pencilClick` 的「点笔不冒泡到整行」、本线读音格的「记法行：全部删空时 notation 键收走」）单独跑 **5/5** 与 **22/22** 全绿、串行跑也不红 ⇒ 是 [tools/run_tests.cjs:98](../tools/run_tests.cjs#L98) 把全部文件交给一次 `node --test` 并行跑时的负载抖动，不是逻辑回归。**结论：本线零回归**。**向导那一处是子 Agent 解的，我逐项验收过**：合并后的组件与远端逐行比，**只少了 5 行、全是注释**，远端每一行代码逐字保留（含它自己那 5 处无条件写 `params.call_time` 的形状缺陷，按 #99 不代改）；`declareArg` 与 `hasFormatArg` 全仓库 `.js/.jsx` **零出现**（远端已删，本线唯一那个调用点在输出格式格里，那格归远端）；本线 `declareLang` / `dropLang` 与重放前**逐字节相同**（809 / 741 字符）。两格改挂远端的 `box(...)` 框：顺序是 设备·参考文本·seed 同排 → `box('format')` → `box('audio')` → **`box('lang', !langNameNow)`** → **`box('pron', !pronModes.length)`** → 权重位；**这个先后是子 Agent 的三方合并判断，不是 Owner 定的**，#112 仍欠一句。行为口径逐条核过没丢：参数名那格永远是空行 + placeholder、无起点按钮、开关格只在 `call.kind === 'cli'` 出现、取值范围/默认值仍按参数名非空才出现、新版 `parameters[]` 只给提示不代写白名单、三个投递方式永远渲染且全不勾、内联模板只在勾了 inline 时出现。**它改了一条合并干净但已过期的守卫**（原来断言区尾那两个「添加」按钮存在），依据是远端 A70 那一行自己写的「区尾『加一位权重位』『添加输出格式』两个按钮撤除」，我核过远端源码里这两个字符串确实为零 ⇒ 改得对，四条「不许有起点按钮」的断言一条没删。**子 Agent 报的向导目录 fail 15 是它数错了，我实测 16**（`env-venv` 是 4 条不是 3 条），已按实测记。**两处如实登记的不干净**：① 合并后 [lib/engines/profile/models.js:20](../lib/engines/profile/models.js#L20) 用本线收口的 `PLACEHOLDER_TOKEN_RE`（:103），而 :34 还留着远端新加的 `POST_TOKEN_RE = /\{([a-z_]+)\}/g`（:198 用在 `post_download`）⇒ **「词法一条」现在实际上是两条**，git 自动合并没报冲突但语义上正是 #111 问的那件事，Owner 没点头我不擅自扩到远端新增那几处；② 引擎目录全量 **832 / 793 pass / 0 fail / 39 skipped**，两条词法并存今天不红。**未 push**（「先不push」仍未撤销）；两道合并门仍未过（真机发声 Owner 已明确往后放，浏览器界面走查本机做不了） |

| 2026-11-13 这一轮末十八（Owner 授权「那你一起做完吧」⇒ 外围那条栈汇合进本线，cut2b 落地） | **分支形状**：`work/multiweight`，base 仍是 `bad7ffc1`；`feat/language-field`（`3967eba6`，34 笔）之上 **10 笔**，`git rev-list --left-right --count feat/language-field...HEAD` = **0 落后 / 10 领先** [实测 2026-11-13]；对 `origin/dev` 是 **3 落后 / 44 领先**（dev 这一轮又自己往前走了 3 笔，本次没再重排）。汇合前的状态打了备份 ref `refs/backup/multiweight-preconverge-20261113` = `3967eba6`，**`feat/language-field` 本身一笔没动**。这 10 笔累计 **48 个文件、+5478 / −612**。**删掉 GSV 写死的那一份**：`lib/gsv/modelState.js`（105 行）与它两份测试（210 + 155 行）整个删掉，全仓库 `modelState` 字样**零出现** [实测 2026-11-13：grep `lib` / `web` / `server.js`]，`lib/gsv/` 现在只剩 `client.js` 与它的测试。换权重执行器改成名片驱动的 [lib/engines/weightSwitch.js](../lib/engines/weightSwitch.js)：常驻按 `base_url \|\| id` 认（:22），只认 `callSlots` 里带 `slot.switch` 的位（:82-90，`{endpoint, query}` 两格），离线→在线时 `reset()`（:59），关机时 `forgetEngine(id)`（:45）。缓存指纹按位：`weightIdentities(profile, cfg)` 按 `slot.name` 索引、共用 `weightSummary.selectedOf`，`FINGERPRINT_VERSION` **2 → 3**（[lib/cache/segmentCache.js:15](../lib/cache/segmentCache.js#L15)）。**一处顺序缺陷是我自己追出来的，不是测试报的**：汇合后 payload 第 3 步同时有了两道守卫 —— `ownedKeys`（格子不得覆盖平台占用的键）与 `isNoSet`（「不指定」这个记号不是取值）。顺序反了会**静默**出错：`maps.text_lang` 也在 `ownedKeys` 里，先按它跳过就记不进 `withheld`，第 4 步从 `defaults` 把语种回填成名片默认值 ⇒ 用户选的「不发」变成「发 auto」。既有四路守卫钉不住这件事（`TOY.defaults` 里没有 `TL`，记号没被记住也没东西可回填，照样绿）⇒ 补一条把默认值填上的守卫 `7a6b9590`，**实测把顺序反过来只红这一条（29 过 1 败），改回来 30 全过**。向导那一处：[tools/engine-wizard/core/validate.js](../tools/engine-wizard/core/validate.js) 换权重位时按平台同一份地址判据（`ea8db4d0`），不再误拦能用的名片。**验收数字（我自己重测）**：汇合那一棵树的全量跑过两次，一次 **4139 / 4007 pass / 36 fail / 96 skipped**、一次 **4140 / 4007 / 37 / 96**（后者是末十九那一刀为了对账退回 HEAD 重跑的）⇒ **同一棵树差的那一条红是「记法行：全部删空时 notation 键收走」那条已登记的并行抖动**（末十七 记过它单独跑 22/22 全绿），不是逻辑差；36 条红名与汇合那次串行跑出来的 36 条逐名 diff 为空。红的仍是那批环境绑定（python 解释器 / venv / uv / torch / `js-yaml` 声明在 [package.json:16](../package.json#L16) 却没装）。**未 push**（「先不push」仍未撤销）；⛔ 两道合并门仍未过 |

| 2026-11-13 这一轮末十九（Owner 定的候选来源那一层落地：#119 + #120 + #117 一刀做完） | **一笔 `c8c1b15e`，7 个文件全在 `web/`，`lib/` 一行没动，+159 / −218**。本线现在 `feat/language-field` 之上 **11 笔**（**0 落后 / 11 领先**），对 `origin/dev` 是 **3 落后 / 45 领先**，树干净 [实测 2026-11-13]。**改的是什么**：`candidatesForSlot` 去掉 `voiceId` 那个入参，候选从「底模 ∪ 当前角色」变成「底模 ∪ 全部角色」，底模那一组仍排最前；参考音频由音色下拉单独决定 ⇒ **权重与参考音频解耦**，Owner 说的那条反向路（「选底模当音色，再走使用其他音色的参考音频」）不再需要。**删三处**：① `voicesForEngine`（音色下拉不再按「这位有没有模型」筛角色 —— Owner「哪怕只训练一半，资产也是有位置的，训练不是还有继续的 refine 吗」）；② `assetIdFromModelPath`（按路径长相倒推归属，而底模目录可被环境变量覆盖 ⇒ 判不准；归属一律走 `ownerOfPath`，按候选清单成员判）；③ [VoiceSidebar.jsx](../web/src/components/generate/VoiceSidebar.jsx) 里那句「参考音频取自 SoVITS 音色…」—— `rvid` 恒等于 `voice.id` 之后 `mixedRef` 永远为假，那段 JSX **不可达**（Owner 纠结的那个「针对 GSV 的逃生口」就是它，答案是删不是改）。**`ownerOfPath` 接上活**（#117 那半）：新增 `slotSummaryLabel`，权重来自别的角色时摘要行前面写那个角色的显示名 ⇒ **新增用户可见文案**（中英各一句）；[GenerateBits.jsx](../web/src/components/generate/GenerateBits.jsx) 里那条描述「跨资产模型来源选择器（issue #3）」的**孤儿注释**删掉（那个选择器从来没建），[ModelPickRow.jsx](../web/src/components/generate/ModelPickRow.jsx) 的注释改成说「两个下拉各挑一份即可」。**⚠ 一处静默回归是我自己追出来的，不是测试报的**：底模候选带 `default:true`（[lib/server/assets.js:64-79](../lib/server/assets.js#L64) 的 `baseCheckpoints`，注册在 [server.js:199](../server.js#L199)），而底模又排最前 ⇒ 照原来「取 default 或第一项」，**每个角色的第一选择都会落到底模上，选谁都是预训练的声音**。所以**展示顺序与默认顺序故意分开**：`reconcileSelection` 多收一个 `voiceId`，默认先从当前角色自己那一组里取（[modelPickers.pure.js:221](../web/src/lib/modelPickers.pure.js#L221)）。**证明这条守卫吃劲**：把那一支改成恒空 ⇒ 57 条里**红 3 条**，改回来 **57 全绿** [实测 2026-11-13]。另一处：`groupsBySlot` 不再依赖 `selectedVoice` 之后，对齐那个 effect 必须自己带上它，否则换角色不重算、下拉空着。**守卫有意反转 7 处**（原来钉「不跨角色」的现在钉「跨角色」），删 10 条（1 条 `assetIdFromModelPath` + 9 条 `voicesForEngine`）加 9 条（4 条 `slotSummaryLabel` + 5 条 `reconcileSelection`），**58 → 57**。**我规格里写的是 10 条 `voicesForEngine`，实际 9 条**：子 Agent 报了这个不符而不是绕过去，我逐条数过确认 9。**验收全部我自己重跑**：`modelPickers` **57/57**、`web/src/lib` **250/250**、`web/src/components/generate` **63/63**、`lib/commentDiscipline` **5/5**、`web/src/unresolvedRefs` **2/2**。**全量那 ±1 我追到底了，不是猜的**：同一棵树先跑本刀（两次都 **4139 / 4007 / 36 / 96**），再把这 7 个文件退回 HEAD 跑基线（**4140 / 4007 / 37 / 96**），再 `git apply` 原样恢复（恢复后 `git diff --stat` 仍是 159/218、`const mine` 仍在 :221；退回前留了补丁与逐文件两份备份）⇒ **差的那一条测试就是 58→57**；**差的那一条红是上面那条已登记的并行抖动**，这次绿了 ⇒ pass 一减一加正好抵平，4007 不动。**我上一版把基线记成 4139 是记错了，实测基线是 4140**，按「错话留在台账上不抹」就地订正。36 条红名是基线 37 条的**子集**，逐名 diff 只差那一条抖动 ⇒ **零回归**。**子 Agent 提出、我没动的三处形状问题（登记不动）**：① `ready` 那道门现在对「没有模型的角色」也放行 ⇒ 它拿到底模的默认值、能生成，唯一的信号是摘要行那个「底模 · …」前缀；② 某一位没有任何资产有模型时仍然卡住**全部位**的对齐（既有，不是本刀带进来的）；③ 跨资产的混搭按 引擎×角色 记住，不是全局。**本刀没动的同类残留**：[CompareRow.jsx:302-333](../web/src/components/compare/CompareRow.jsx#L302) 仍是 GSV 形状（`gptCheckpoint` / `sovitsModel` / `mix` / `gptVoiceId` / `sovitsVoiceId`），且归属是底模时仍会 `setRefSource('cross')`（:316 / :327）⇒ 归 #116。⛔ **浏览器界面走查仍未过**：这一刀全是 JSX，本机跑不了 vitest；`commentDiscipline` 那 5 条绿是 [lib/commentDiscipline.node.test.js:66](../lib/commentDiscipline.node.test.js#L66) 用 `@babel/parser`（`plugins: ['jsx']`）**真解析**每个 `.js/.jsx`，所以它是**语法**验证、不是渲染验证。要人看的三处：换角色时默认选择落在自己那一组、跨角色挑权重后摘要行的归属前缀、只训了一半的角色现在出现在音色下拉里。**未 push** |

| 2026-11-13 这一轮末二十（刀8 / #115：配方分发按名片的位与 param 送权重，投递侧写死的 GSV 键名清零） | **一笔 `105ad144`，2 个文件都在 `lib/routes/`，+136 / −8**。本线现在 `feat/language-field` 之上 **13 笔**（**0 落后 / 13 领先**），对 `origin/dev` 是 **5 落后 / 47 领先**，13 笔累计 **58 个文件、+5781 / −842**，树干净 [实测 2026-11-13]。**改的是什么**：[lib/routes/synthesis.js:187-216](../lib/routes/synthesis.js#L187) 原来把配方的两个权重字段硬映射到 `gpt_model` / `sovits_model`，换一台引擎就把权重挂到没人读的键上，现象是「以为换了模型而声音没变」且不报错。现在按位序取名片的 `weight_slots[i].param` 当键名，与整音色那条路同一份判据（[lib/assets/slotPicks.js](../lib/assets/slotPicks.js)）。改完这两个键名在本文件**零出现**（剩下的 `gpt` / `sovits` 字样是 :101 注释、:190 存量字段名、:273 反例注释）。**按位序对不是新造的口径**：存量配方顶层只有两个权重字段，界面上早已按「第 0 位 / 第 1 位」读它们（[RecipeModelRebind.jsx:38-39](../web/src/components/broker/RecipeModelRebind.jsx#L38)、[RecipeCard.jsx:108-109](../web/src/components/broker/RecipeCard.jsx#L108)）⇒ **盘上格式一个字不改、不需要迁移**；按位存权重那一份格式升级归 #114，本刀只做投递侧。**为什么报 400 而不是像 `pickSlotWeights` 那样跳过**：那边是平台替用户挑，没挑到就是没有过承诺；这边是用户明确钉了一份文件，发不出去必须说（同文件 :143-145「不回落：回落会把名片写错表现成声音不对」是同一条原则）。**两句分开写，因为补救办法不同**：名片没有这一位 ⇒ 去 Broker 页重挑；这一位没声明 `param`（运行中换不了，[lib/engines/profile.js:161](../lib/engines/profile.js#L161) 原文「不写 param 合法」）⇒ 重挑也没用，只能把这一份取消。code 都是 `RECIPE_SLOT_NOT_DELIVERABLE`。**用户可见文案有变化**：新增两句英文 400，另两句把引擎字段名换成第几位（`model slot N rejected` / `pinned model slot N is missing`），中文文案没动。**GSV 不受影响，是我自己读名片核的**：盘上那个键叫 `weights`（不是 `weight_slots`，后者是 [lib/engines/profile.js:409](../lib/engines/profile.js#L409) 解析后的名字），GSV 两位依次是 `gpt`(param `gpt_model`) / `sovits`(param `sovits_model`)，按位序对上去与原来写死的映射逐字相同。**⚠ 8 条新守卫里 4 条一开始红，原因是夹具不是产品**：观察点原来放在 `generateOneSegment`，而按配方分发这一支根本不走分段合成，它自己组好 `cfg` 交给 `buildTtsPayload`（[synthesis.js:576](../lib/routes/synthesis.js#L576)）⇒ 那 4 条成功路径一直取到 `undefined`。把观察点挪到真的被调的那一处之后 13 全绿，产品代码一行没为它改。**就地订正一处行号**：`105ad144` 的提交信息里把这一处写成 `synthesis.js:570`，那是把 400 拆成两句之前的行号，拆完实际在 **:576**；按「错话不抹」不改提交信息，以本行为准。顺带补强既有那条「名片说不要参考音频就放行」：它原来只断言响应非空，**从来没证明真的去合成了**，现在断言 `cfg` 走到了组请求体那一步。**证明这一刀吃劲**：把旧那段写死的循环原样放回去 ⇒ **13 条里 7 过 6 败**（两条主张「没钉的位不出现」的照样绿，两个版本都满足），从备份恢复后 13 全绿 [实测 2026-11-13]。**两道文案守卫各抓到我自己写的一处注释**：`commentDiscipline` 判双破折号、`toneGuard` 判「对不上」，都改成技术陈述 ⇒ 这两道守卫对注释同样吃劲，不是只扫用户可见文案。**验收数字（全部我自己重测）**：本文件 **13/13**；`lib/routes` + `toneGuard` + `commentDiscipline` **179/179**；全量 **4147 / 4015 pass / 36 fail / 96 skipped**，**连跑两次同数、36 条红名逐名 diff 为空**（基线 4139 / 4007 / 36 / 96，+8 测试 +8 过正好是本刀这 8 条）。**第一次跑曾多两条红，两条都追到底**：① `toneGuard` 那条是我上面那句注释（已修）；② 「连接中断后从 .tmp 续传，最终文件完整」报 `WRITE_ERROR: Cannot call write after a stream was destroyed`（[downloadResumeRetry.node.test.js:61](../tools/engine-wizard/test/downloadResumeRetry.node.test.js#L61)），**单跑 3/3 全绿**，且该测试只 require `tools/engine-wizard/core/download.js` 与 node 内置模块加一个本地 http server，**依赖图到不了本刀改的文件** ⇒ 既有竞态，另记任务（#130），不在本刀修，第二次跑它自己绿了。**本刀只动 broker 的配方分发这一支，同类残留另有四处，逐处量到行并分别登记，不含糊成「都清了」**：① Flow 引擎参数节点写死两格（[lib/flowgraph/docs.js:113-118](../lib/flowgraph/docs.js#L113) 标签「GPT 模型」「SoVITS 模型」，紧接着 :119-122 的注释自己写着「lib/ 里不许有第二份写死的引擎参数清单」并把留下的三条说成资产字段，**注释与代码相反**；写侧 [adapter.js:227-228](../lib/flowgraph/adapter.js#L227)）⇒ #131；② 音色登记里 `gpt_model` / `sovits_model` **只写不读**（[lib/routes/voices.js:61](../lib/routes/voices.js#L61) 写、:98-99 保留，全仓库再没有读处；同文件 :244 已把同族的 `gpt_model_exists` / `sovits_model_exists` 删掉，理由原文「留着就是留一个会说谎的字段」⇒ 这件事做了一半）⇒ #132，删它是盘上格式与接口回答的变化，不是纯内部清理；③ 前端 [web/src/lib/recipes.js:41](../web/src/lib/recipes.js#L41) 的 `RECIPE_WEIGHT_FIELDS` 与 :97-98、④ [ReferenceCompareTab.jsx:384-385](../web/src/components/compare/ReferenceCompareTab.jsx#L384) 组请求体时写死这两个键 ⇒ 都归 #116（后端已按名片送，前端不改则换引擎时仍按 GSV 的键名存/发）。**远端在这一轮里又自己往前走了 5 笔**（`bad7ffc1` → `6cfb10ea`，reflog 显示是别处 push 更新的远端跟踪 ref，本线没 fetch 也没 push），**交集 3 个文件** [实测 2026-11-13]：共享台账（表尾追加，惯例）、[lib/engines/supervisor.js](../lib/engines/supervisor.js)、`supervisor.node.test.js`。**supervisor.js 有一处真冲突但语义不打架**：两边都在 `:403` 的 `this._setPhase(id, null)` 之后插行，本线插 `if (this.onStopped) this.onStopped(id)`（进程退出后驻留的权重同时失效），远端插 `const tail = tailOfEngineLog(proc, 800)` 并把日志末尾接进那句退出提示 ⇒ 重排时**两边都留**即可，不是二选一；测试文件两边区域不相交（本线 :48 / :358，远端 :279）。远端那笔 `bac9944b`「合成失败要说清为什么」改的是向导的 verify 一路（`spawnEngine` / `supervisor` / `verify_audio.py` / `StepVerify.jsx`），**没碰 `lib/routes/synthesis.js`**，与本刀新增的 400 文案无重叠。**共享台账编号第三次被占**：远端 `aa6ab949` / `6cfb10ea` 把 **A146**（A 级真跑 9 台）与 **A147**（合成失败诊断）占走 ⇒ 本线两行改成 **A148**（语种/读音）与 **A149**（多权重位），与末十七 那次 A145 被占同一处置，历史编号不改写。**未 push**（「先不push」仍未撤销）；⛔ 两道合并门仍未过（真机发声 Owner 已明确往后放，浏览器界面走查本机做不了；本刀是后端路由，界面走查那一道对本刀无新增要看的东西） |

| 2026-11-13 这一轮末二十一（刀9 / #114：配方按名片的位名存权重，补齐 v4 那一格，**不 bump schema**） | **一笔 `8cf4b6fe`，6 个文件（5 改 1 新），+487 / −17**。本线现在 `feat/language-field` 之上 **15 笔**（**0 落后 / 15 领先**），对 `origin/dev` 是 **5 落后 / 49 领先**，15 笔累计 **62 个文件、+6261 / −850**，树干净 [实测 2026-11-13]。**改的是什么**：配方原来只有 `gpt_ckpt` / `sovits_pth` 两个顶层权重字段，装得下两位，第三位**保存成功、值没了**。现在多一张 `weights` 表，键就是这台引擎名片里的位名，值与那两个存量字段同一套托管路径规则（裸字符串或 `{ base, path }`）。三处：存储 [lib/recipeStore.js:304-330](../lib/recipeStore.js#L304)（收表、互斥、空值位不落盘）与 [:395-398](../lib/recipeStore.js#L395)（落盘字面量）、保存路上的路径分类 [lib/server/recipeFields.js:20-27](../lib/server/recipeFields.js#L20)（非 v3 字符串语义）与 [:50-57](../lib/server/recipeFields.js#L50)（v3 对象化，每一位都用 **model** 权限）、投递 [lib/routes/synthesis.js:193-231](../lib/routes/synthesis.js#L193)（按位名找位，找到才挂 `slot.param`）。**不 bump schema_version，这是本刀最要紧的一条判断**：[:10](../lib/recipeStore.js#L10) 那句本来就写着「配方成为闭合的调用目标，**除 text 外什么都不缺**，包括去哪台引擎」，`engine_id` / `engine_params` 已在 `206aa370` 落地 ⇒ `weights` 是 **v4 没做完的那一格，不是 v5**。存量配方更新时保留自己的 `schema_version`（既有行为，本刀补守卫钉住），迁移仍是显式、由用户发起 ⇒ **本刀不欠迁移**。我上一轮按「新格式要新版本号」的惯性差点开 v5，读文件头才收回。**键按位名而不是数组**：仓里所有按位的结构都按名字认（[lib/assets/slotPicks.js](../lib/assets/slotPicks.js)、`weightSummary.selectedOf`、`launch_weights`、[web/src/lib/modelPickers.pure.js](../web/src/lib/modelPickers.pure.js)），数组会把刀8 刚绕开的位序耦合又请回来。**两条存法互斥，且一个位都没钉时整个 `weights` 键不落盘（不是落一个空表）**：读取方按「非空普通对象」判新格式，盘上一个 `{}` 会让存量那两个字段静默失效 ⇒ 这是本刀唯一一处「写少了才对」的地方，守卫钉的是 `weights` 键**不存在**而不是等于 `{}`。`weights` 是**整表替换不是合并**，与 `engine_params` 同语义（既有守卫 [lib/recipeStore.v4.node.test.js:126](../lib/recipeStore.v4.node.test.js#L126)）。**位名在保存时不对名片校验**，理由同 `paramTypesOf`（[:136](../lib/recipeStore.js#L136) 原文「存一条配方不该因为某台引擎现在装得不对而失败」）：发不出去的位由合成层当场报 400（刀8 那两句）。**顺带修两个既有缺陷，都是本刀新判据让它们变得可达**：① `create` 的 force 分支把 `normalize(payload, existing.data)` 的结果直接写盘、不看 `re.ok` ⇒ 第二次规整失败时 `atomicWrite(file, undefined)`，**实测抛 `TypeError [ERR_INVALID_ARG_TYPE]: The "data" argument must be of type string or an instance of Buffer, TypedArray, or DataView. Received undefined`**，路由表现为 500 而不是 400（[:437](../lib/recipeStore.js#L437) 补一行判据）；② `update` 先把旧记录并进 payload（[:493](../lib/recipeStore.js#L493)），**只送 `weights` 的调用方会继承到非空的 `gpt_ckpt`**，被互斥判据拒收，报错还说「请改送 weights」—— 等于把调用方已经做对的事判成错，也是给 #116 埋的坑。改在 [:503-509](../lib/recipeStore.js#L503)：patch 送了 `weights` 就把继承来的那两个键删掉，用 `hasOwnProperty` 区分「没送」与「显式送空」。**这一处是子 Agent 报出来的，它当时的处置是让测试显式送 `gpt_ckpt:''` 绕过去，我改成修产品代码并把那条测试改回只送 `weights`** ⇒ 守卫现在钉的是调用方真的会发的那个请求。**用户可见文案有变化**：新增一句英文 400（同一次请求里既送 `weights` 又送存量字段）；按位名钉的位报错时带位名（`model slot 'codec'`），存量位仍按第几位报 ⇒ **刀8 那四句 400 在存量模式下逐字不变**（`label` / `detail` 两个变量分开就是为了这个）。中文文案没动。**⚠ 前端一个字没动，这是本刀的边界不是完成**：用 API 存了 `weights` 的配方，在生成页「加载配方」里还看不到权重，要等 #116；目前**没有任何界面写 `weights`**（[web/src/lib/recipes.js:41](../web/src/lib/recipes.js#L41) 的 `RECIPE_WEIGHT_FIELDS` 仍是那两个字段名）⇒ 界面上存出来的配方走不到这条新路。**验收数字（全部我自己重跑，不取子 Agent 报的数）**：八个文件合跑 **112/112**（`recipeStore.v4` **13→27**、`recipeStore` 30、`recipeView` 13、`recipeFields` **新建 7**、`synthesis.recipeEngine` **13→20**、`recipes.baseVoice` 5、`toneGuard` 5、`commentDiscipline` 5）；加 `envIsolation` 共 **115 / 113 pass / 0 fail / 2 skipped**。**全量连跑两次同数 4175 / 4042 pass / 37 fail / 96 skipped**，刀8 基线 4147 / 4015 / 36 / 96 ⇒ **+28 测试正好是 14+7+7 条新守卫、+27 过**；**36 条基线红名两次逐名 diff 都为空**。**第 37 条两次不是同一条，两条都追到底**：第一次是「连接中断后从 .tmp 续传，最终文件完整」（#130），第二次是「HTTP 层：/wizard/env/cancel 能停掉正在跑的安装并如实回 INSTALL_CANCELLED」（[installCancel.node.test.js:402](../tools/engine-wizard/test/installCancel.node.test.js#L402)，断言原文「取消后必须留下『环境不完整』的标记」，:473，跑了 3241ms）。**这次不靠「只 require 一个文件」这种眼估，写脚本把 require 图逐文件走完**：`installCancel` 可达 **38 个文件**、`downloadResumeRetry` 可达 **1 个**，本刀改的四个文件（`recipeStore.js` / `recipeFields.js` / `synthesis.js` / `pathResolver.js`）**一个都到不了**（`wizardbridge.js` 唯一伸进 `lib/` 的那条是 `lib/engines/deviceValue.js`，该文件零 require）。cancel 那条**单跑 3/3 全绿**，单跑时那 5 条红全是既有的 `uv` 缺失族、**逐名都在基线 36 条里** ⇒ 两条都是向导真进程计时的负载抖动，不是本刀回归。**#130 的登记要订正**：上一轮记的是「单跑 3/3 绿」，本轮再单跑三次得 **3/0、3/0、2/1** ⇒ 它**不是纯负载相关**，单跑也会红；记完 #133 再复核三次又得 **3/0、3/0、3/0** ⇒ **单跑六次只红一次**，两次测量都留在纸上、不取后一次抹前一次，#130 的描述按这个改口。cancel 那条另记 **#133**（单跑 3/3 绿，要查的是杀进程与写「环境不完整」标记的先后）。**证明这一刀吃劲（三次实验，全部我自己跑）**：① 把按位名那一支关掉 ⇒ `synthesis.recipeEngine` **20 条里 14 过 6 败**，正好是 6 条按位名的新守卫，「存量配方在三位引擎上仍只送前两位」那条与既有 13 条全绿；② 两个修复都关掉 ⇒ `recipeStore.v4` **27 条里 24 过 3 败**；③ 只恢复 `update` 那个修复、`create` 那个仍关着 ⇒ **26 过 1 败** ⇒ 归因干净（update 修复吃 2 条、create 修复吃 1 条），force 分支那条的失败原文就是上面那句 `ERR_INVALID_ARG_TYPE`。**三次实验后六个文件按 sha256 逐个核过，与实验前逐字节相同**。**真 GSV 名片核过、且跑的是真路由**：盘上那个键叫 `weights`（不是 `weight_slots`），两位依次 `gpt`(param `gpt_model`, switch `/set_gpt_weights`) / `sovits`(param `sovits_model`, switch `/set_sovits_weights`)，`applies_at` 都是 `call`；临时脚本（在 `$TEMP`，未提交）挂真 express 路由 + 真 `resolveEngineProfile('gpt-sovits')`，存量配方与按位名配方各跑一次 ⇒ **投递参数逐字相同**；第三位填个名片没有的名字 ⇒ **400 `RECIPE_SLOT_NOT_DELIVERABLE`**，原文 `Recipe 'alice/calm' pins a weight for model slot 'codec', but engine 'gpt-sovits' declares no such slot. Re-bind it in the Broker page.` ⇒ **对唯一装着的那台引擎，这次格式升级无损**。**新守卫的夹具用编出来的位名**（`acoustic` / `vocoder` / `codec`），不是 GSV 那两个 ⇒ 钉的是「存储层不认识任何引擎」这件事本身；`recipeStore.v4` 那条「非注释代码里不许出现具体引擎名」的既有守卫（[:133](../lib/recipeStore.v4.node.test.js#L133)）照样绿。**就地订正两处我自己写进提交信息的行号**（按「错话不抹」不改提交信息，以本行为准）：`8cf4b6fe` 把 `update` 那句 `merged` 写成 `:491`，实际 **:493**；把 `paramTypesOf` 的理由写成 `:132-143`，那句原文在 **:136**、函数体 :137-144。**远端这一轮没再往前走**（仍 `6cfb10ea`，5 落后），`supervisor.js:403` 那处两边都留的解法照末二十。**未 push**（「先不push」仍未撤销）；⛔ 两道合并门仍未过（真机发声 Owner 已明确往后放；本刀是后端存储与路由，界面走查那一道对本刀无新增要看的东西，但 #116 落地时要连着看「按位存的配方在生成页加载出来」这一条） |
| 2026-11-13 这一轮末二十二（刀9 的前端那一半 / #116：Broker 换模型面板按名片画全 N 位，配方权重按位名读写；顺带删掉因此没人调的那条路由） | **两笔**：`34d99507`（10 个文件全在 `web/src/`，**+486 / −323**）与 `c4b054e5`（2 个文件在 `lib/`，**+1 / −53**）。本线现在 `feat/language-field`（`3967eba6`，一笔没动）之上 **19 笔**（**0 落后 / 19 领先**），19 笔累计 **72 个文件、+6750 / −1226**，树干净 [实测 2026-11-13]（**⚠ 本格这组「19 笔 / +6750 / 53 领先」都是 `c4b054e5` 那一刻的数，本笔台账 `ab468a2e` 自己没算进去**：它是第 20 笔、2 个文件 +5 / −4 ⇒ 到它为止 **20 笔、72 个文件、+6751 / −1226、对 `origin/dev` 8 落后 / 54 领先**，要重排的是 20 笔 [实测 2026-11-13 重数]）。**对 `origin/dev` 变成 8 落后 / 53 领先**（远端这一轮又自己往前走了 3 笔到 `67631d61`，详见本格末尾）。**这一刀补的是末二十一 明确留下的那半**：后端已收下按位名的 `weights` 表，但当时没有任何界面写它 ⇒ 界面上存出来的配方走不到那条新路。现在三个写入口（生成页、对比页、保存对话框）与两个读出口（生成页加载配方、Broker 卡片与换模型面板）全接到那张表上。**配方的权重形状只在一处认识**：[web/src/lib/recipes.js](../web/src/lib/recipes.js) 的 `recipeWeightsOf`（:38 读，按位名索引；:51 存量那两个字段按名片位序落到前两位，这是读旧数据不是兼容开关）、`recipeWeightFields`（:63 写，键是位名，`weights` 键总是出现 ⇒ 整表替换，与 `engine_params` 同规矩）、`recipeWeightPreview`（:76 只列真钉住了的位）、`recipeToGenerateParams`（:89，第 4 个参数 `slots` **必传**，:92 漏传当场抛 `TypeError`；:120-121 按名片的 `param` 送每一位、没有 `param` 的位走 `launch_weights`）。删掉 `RECIPE_WEIGHT_FIELDS` / `weightsToRecipeFields` / `RECIPE_WEIGHT_LABELS` / `storable`。**漏传位表为什么必须抛而不是回落**：漏传时每一位的权重都认不回来而且不报错，界面看着正常、声音回到默认模型 —— 这正是这条线一直在清的那种坏法。**面板**（[RecipeModelRebind.jsx](../web/src/components/broker/RecipeModelRebind.jsx)，**266 → 202 行**，行数是我自己 `wc -l` 量的，子 Agent 报的 267→200 不准）：一位一栏（:120 `slots.map`），栏数与栏标题都由名片的 `weight_slots` 决定（:27 `slotsOf`）；引擎身份读配方自己记的 `engine_id`（[RecipeCard.jsx:25](../web/src/components/broker/RecipeCard.jsx#L25) 在已装引擎列表里找名片），**删掉 `engineOfRecipe`**（按钉住的权重路径反查引擎 ⇒ 把「这份文件属于谁」当成「这张配方要连哪台引擎」，两件事并不等价）；候选走 `candidatesForSlot`（:30，跨全部角色 ∪ 底模、底模那一组排最前，末十九 定的 #119），**删掉按角色问后端要模型位的那条 fetch 与它的缓存**；每栏都留「自定义路径」这条出口，所以一个候选都没有的位照样有栏；列不出模型位时 :93-102 说得出**三种原因与各自的恢复办法**，:114 把那句画出来，:195 **并禁用保存按钮**。**⚠ 产品可见的控件移除，必须声明**：面板里的 **Voice ID 下拉删掉**。候选跨全部角色之后它决定不了任何事，而配方的 `role` 就是它的身份，这个面板不改它；参考音频仍由音色下拉单独决定（权重与参考音频解耦）。**⚠ 用户可见文案有变化：新增 7 处、删除 4 处（中英各一句）**。新增：面板那三句原因（配方没记引擎 ⇒ 去生成页载入后重新保存 / 引擎不在已装列表（已卸载或名片解析失败）/ 名片没声明位）、`这一位不指定`、自定义路径那一项的中文（英文 `— custom path… —` 原来写死在 JSX 里，现在过 `t()`）、保存对话框的 `没有钉住任何模型位`（[Dialogs.jsx:106-109](../web/src/components/common/Dialogs.jsx#L106)）、卡片的 `列不出模型位，原因见「更换模型」。`（[RecipeCard.jsx:125-129](../web/src/components/broker/RecipeCard.jsx#L125)）。删除：卡片的 `模型位 1` / `模型位 2`（改成名片的 `label`，**GSV 上显示为 GPT / SoVITS**）、面板的 `Voice ID` 标签、两句英文占位 `— select a checkpoint —` / `— select a model —`（换成恒在的「这一位不指定」）、保存对话框的 `暂时无法写入配方`（**那句判据是假的**：格式已经装得下任意位）。**对比页只动配方那一座桥，模型轴一个字没动**：[ReferenceCompareTab.jsx:135-136](../web/src/components/compare/ReferenceCompareTab.jsx#L135) 存配方时补 `engine_id` 与 `engine_params` —— 原来这两格不送，后端只能收进 `_unassigned` 占位格，按配方分发时报 **400 `RECIPE_NO_ENGINE`**，这是本刀顺带修掉的一个真实分发缺陷；:150 按位名整表送、:345-346 加载配方时按位名读回。`buildModels` 的笛卡尔积、`CompareRow`、`compare.rowModels` 的持久化形状、**[:401-402](../web/src/components/compare/ReferenceCompareTab.jsx#L401)** 组请求体时写死的 `gpt_model`/`sovits_model` **都仍是 GSV 形状** ⇒ **#134**，不在本刀顺手改（那是另一个构造，不是同一座桥；末二十一 记的 :384-385 是当时的行号，本刀加行后挪到 :401-402）。**第二笔删的是死代码**：`/api/recipes-models/:role` 整条路由（它存在的理由就是「按角色反查引擎与模型位」，前端不再问它），以及因此没有消费者的 `enginesInMeta`（[lib/assets/modelLayout.js](../lib/assets/modelLayout.js) 的函数 + JSDoc + 导出项）、路由文件顶部那句 require 与注释、ctx 解构里不再用的 `ASSETS_DIR` / `fs` / `path`。**全仓库 grep 核过唯一调用方**（剩下的命中只有 `web/dist` 里**未跟踪**的旧构建产物，以及钉「不许再调它」的那条守卫）；前端 `modelPickers.pure.js:173` 同名那一份是另一回事、仍有活调用方，不动；`slotFromMeta` 保留（三个活调用方）。**接口回答有变化**：`GET /api/recipes-models/:role` 从 200 变 404，这是只有本项目前端在用的内部端点，OpenAI 兼容面与配方 CRUD 一个字没动。**回滚顺序已写进提交信息**：第二笔可单独回滚（恢复一个没人调的路由），单独回滚第一笔不行（旧面板会去调已删的端点）⇒ 那两笔要一起回滚。**⚠ 六处缺陷是我自己追出来或自己补的，不是测试报的，逐处记**：① **初始化 effect 原来依赖位表数组**（子 Agent 写的），而 `mergeProcessState`（[web/src/lib/engines.js:533-548](../web/src/lib/engines.js#L533)）在进程状态一变时就返回新引擎对象、App 每 8 秒轮询一次 ⇒ **用户改到一半选择被重置回配方里的旧值**。改成依赖位名签名 `slotKey`（:56）。**写脚本量过而不是眼估**：数组身份保持 `false`、引擎对象身份保持 `false`、名片 `weight_slots` 不变 `true`、`slotsOf` 每次返回新数组 `true`、位名签名跨轮询稳定 `true`、无变化那一轮身份保持 `true`。`recipe` 故意不进依赖，否则保存后 `load()` 刷新会把「Models updated」那句抹掉。② **删掉 `storable` 造出一处新的静默**：旧的「暂时无法写入配方」判据是假的，但删掉之后「有位可钉却一位都没钉」就一句解释都没有了 ⇒ 补一句真的（上面那 7 处之一）。③ **守卫太弱**：`CODE.includes('msg-warn')` 即使把 blocked 那句删掉也照样绿，因为 `extConfirm` 那块也用 `msg-warn` ⇒ 改成精确 JSX 正则，并**新加一条钉保存按钮禁用**。④ **卡片从「恒画两行」变成「一行都不画且不说原因」**：存量配方多数没记 `engine_id`（那一格是 `206aa370` 才落的），所以这是**常见情况不是边角** ⇒ 补一行说明并加守卫。⑤ **差点 shipped 一处死引用**：面板里抄了 `title={s.help || ''}`，而**名片的 `weights` 段根本没有 `help` 这一格**（[engines/_TEMPLATE/manifest.json:84-86](../engines/_TEMPLATE/manifest.json#L84) 只有 `name`/`label`/`applies_at`，`help` 只在 `param_schema` 上且形状是 `{en,zh}`；`lib/engines/profile.js` 里 `help` 零出现，`slotsOf` 也不带它）⇒ 就地删掉，不抄这处死代码；[ModelPickRow.jsx:45](../web/src/components/generate/ModelPickRow.jsx#L45) 那处**既有**的死引用另记 **#136**（要定的是产品口径：模型位到底要不要一句说明，两条路都不是纯内部清理）。⑥ 守卫注释里把回落那一处写成 `lib/recipes.js`，实际是 `web/src/lib/recipes.js` ⇒ 就地改对。**验收数字（全部我自己重跑，不取子 Agent 报的数）**：定向 broker **10/10**、`web/src/lib` **265/265**、generate **63/63**、compare **12/12**、`web/src` 整个 **438/438**；加 `commentDiscipline` 与两道 `toneGuard` 七处合跑 **364/364**；后端 `lib/routes` + `lib/assets` + `recipeStore` + `recipeStore.v4` + `recipeView` + `commentDiscipline` + `lib/toneGuard` 合跑 **319/319**。守卫 `noHardcodedEngine` **7→10**、`recipes.node.test` **18→33**。**全量一共跑了四次**（前三次是在我补④⑤⑥之前，最后一次是最终树）：最终树连跑两次 **4193 / 4061 pass / 36 fail / 96 skipped** 与 **4193 / 4060 / 37 / 96**；末二十一 基线 4175 / 4042 / 37 / 96 ⇒ **+18 测试正好是 3+15 条新守卫**，**36 条基线红名逐名 diff 为空**。**第 37 条四次里出现过两种，都追到底、不靠眼估**：① 「连接中断后从 .tmp 续传，最终文件完整」= 已登记的 **#130**；② 「handleDownloadManifest — 响应每条都带 repo/tool」= **新登记 #137**，失败原文 `0 !== 200`（[download.node.test.js:500](../tools/engine-wizard/test/download.node.test.js#L500)），**根因在测试自己身上**：:496 调端点（同步返回 true、内部走 promise 链，真发一次 HTTP 到本地起的服务器 + 读盘），:499 用 **固定 50ms** `setTimeout` 等它落地，负载高时那条链超过 50ms、`res.writeHead` 还没被调，`status` 仍是 :489 的初值 0。**单跑 3/3 全绿 35/35**；写脚本把 require **与 import** 图逐文件走完，可达 **38 个文件**、本刀改的 **12 个一个都到不了**（`changed reachable: NONE`）⇒ 不是本刀回归。**证明这两条新守卫吃劲（两次变异，我自己跑）**：删掉卡片那行说明 ⇒ **10 条里 9 过 1 败**，失败原文就是新加那条断言；去掉保存按钮的 `|| !!blocked` ⇒ **9 过 1 败**。两次之后两个文件按 **sha256** 核过，与变异前逐字节相同（`RecipeCard.jsx` = `0ad0b6b2…`）。**⚠ 远端这一轮又往前走了 3 笔**（`6cfb10ea` → `67631d61`：`9995c006` 失败诊断收成平台一份、`a95eebd7` 两个集成测试改读结构化错误体、`67631d61` 台账补 A148），本线**没 fetch 也没 push**，是别处更新的远端跟踪 ref。**`merge-tree --write-tree` 干跑（不是眼估 hunk 范围）：3 处撞车** —— 共享台账（A 表追加，惯例）、[lib/engines/supervisor.js](../lib/engines/supervisor.js)、[lib/services/synthesisService.js](../lib/services/synthesisService.js)。**三处都是「两边在同一处各加行」，两边都留即可，没有语义打架**：supervisor 那处仍是本线 `if (this.onStopped) this.onStopped(id)` 与远端 `const tail = tailOfEngineLog(proc, 800)`（位置从 :403 挪到合并树的 :428）；synthesisService **两处**（合并树 :464 与 :532）是本线 `pronRequestError(err)` 提前抛与远端把 502 的 body 包进 `segmentFailureBody(err, …)` ⇒ 留本线那两行 + 远端那句 throw。**`lib/routes/synthesis.js` 这次自动合**（两边都在文件顶部 require 块加行，git 自己解开了）。**共享台账编号第四次被占**：远端 `67631d61` 把 **A148**（诊断提到平台尺度）占走 ⇒ 本线两行改成 **A149**（语种/读音）与 **A150**（多权重位），与末十七/末二十 同一处置，历史编号不改写。**是否重排归 Owner 点一句，本轮没重排**（重排要重写 19 笔，不是顺手做的事）。**⛔ 浏览器界面走查仍未过，这一刀尤其要看**：全是 JSX，本机跑不了 vitest；`commentDiscipline` 那 5 条绿是 [lib/commentDiscipline.node.test.js:66](../lib/commentDiscipline.node.test.js#L66) 用 `@babel/parser`（`plugins: ['jsx']`）**真解析**每个 `.js/.jsx`，所以它是**语法**验证、不是渲染验证。**要人看的四处**：三位引擎的面板画出三栏（不是两栏）、列不出位时那三句原因与保存按钮变灰、卡片上模型行的标签变成名片的 label（GSV 上是 GPT / SoVITS）、对比页存的配方在生成页加载得回来（末二十一 点名要连着看的那一条）。真机发声那道门 Owner 已明确往后放。**未 push**（「先不push」仍未撤销） |

---

## 1. 三条各自的落点

### 1.1 `language` 字段（名片顶层新格）

| 事实 | 落点 |
|---|---|
| 名片 schema：`param` / `choices`（带 `label`）/ `default` 三段，键集不认的键当场报 | [lib/engines/profile/languages.js](../lib/engines/profile/languages.js) |
| 顶层那一格在解析链里注册（与 `pron` 同一批） | [lib/engines/profile/topkeys.js](../lib/engines/profile/topkeys.js) · [lib/engines/profile/fields.js](../lib/engines/profile/fields.js) |
| GPT-SoVITS 的值表从写死改成名片声明（`text_lang`，默认 `auto_zh_ja_yue`） | [engines/gpt-sovits/manifest.json:150](../engines/gpt-sovits/manifest.json) |
| 模板名片给形状，不给具体引擎的取值 | [engines/_TEMPLATE/manifest.json](../engines/_TEMPLATE/manifest.json) |
| 路由对每台引擎**必须**答这一格：没落点交 `null`，⛔ 不许缺键 | [lib/routes/engines.js](../lib/routes/engines.js) |

契约键的职责：把界面那一格开开、把这一台引擎的落点叫什么交出来。取值范围是**可选**的：
名片写了就用，没写平台不编，那一格仍然开着，只是候选来自回落表且用户可以自己打（§3.5）。
它不替引擎判「这个值对不对」，也不在语种之间做翻译 —— 候选值逐字来自名片或用户自己打的，
发出去的就是那串。

> 这一句在 2026-11-04 之前写的是「把选不了的筛掉」，那是 select 时代的说法，见 §8 第 2 行。

### 1.2 语种落点的自动探测（向导侧，两条通道合起来判）

[tools/engine-wizard/core/langProbe.js](../tools/engine-wizard/core/langProbe.js) 把引擎自己 venv 里的反射
和上游 argparse 的 AST 抽取合起来回答：有没有这个落点、叫什么、在加载期还是调用期、值域能不能自动拿到。

`phase` 决定人确认之后写名片的哪一段，两边不重叠：

| 相位 | 写进哪儿 | 为什么 |
|---|---|---|
| `call` | 名片 `language` 段（`param` / `choices` / `default`） | 值随每次请求发出去，平台已经接好这条路 |
| `load` | 只把参数名列进 `params.load_time`，`language` 段**不写** | 语种在那种引擎上是「改了要重启」的格子，投递走 `engine_load_params` → `launchPlan.load_params`；`language` 段收了 load 等于声明一件平台做不到的事 |

拿不到值域时必须 `needs_human=true`，不许拿默认值当值域 —— 猜错的语种不会报错，只会让声音悄悄不对。
**这一条挡住的是「把闭集写进名片」那一步，不再挡住语言栏本身**：21 台里 19 台拿不到闭集，
拿不到就撤掉那一栏等于把语言栏从绝大多数引擎上收走（§3.4 的数），所以那一格改用逃生口（§3.5）。

### 1.3 三种读音投递方式

| 档 | 发出去的是什么 | 谁在今天走这条路 |
|---|---|---|
| `overrides` | 原文逐字不动，读音走单独的键 | GPT-SoVITS 今天唯一的走法 |
| `inline` | 原文照发，读音按名片 `inline_template` 拼进文本 | 只认文本内联标记的那一类 |
| `phonemes` | 命中的那一段整段换成读法，那几个字不再作为原文发过去 | 音素输入那一类 |

| 事实 | 落点 |
|---|---|
| 投递方式 / 记法 / 内联模板的 schema 与词表 | [lib/engines/profile/pron.js](../lib/engines/profile/pron.js) |
| **唯一出口**：三条发送路径（分段 / OpenAI 兼容 / 流式）共用，所以不存在「一条改了另两条没改」 | [lib/engines/pronDelivery.js:161](../lib/engines/pronDelivery.js) · 调用点 [lib/server/synthesis.js](../lib/server/synthesis.js)（在拼请求体之前） |
| 请求级三个 code 走 **400**，不再被 502 兜底盖成「去看引擎日志」 | [lib/services/synthesisService.js:15](../lib/services/synthesisService.js)（整段支 `:336`、分段支 `:383` 各一处） |
| code 的清单只在一处定义 | `PRON_REQUEST_CODES`（[lib/engines/pronDelivery.js:31](../lib/engines/pronDelivery.js)） |
| 前端词表与门控（`pronModes` / `hasPronBar` / `initialPronMode`） | [web/src/lib/engines.js:103-150](../web/src/lib/engines.js) |
| 一套输入 + 投递方式**按引擎存**（Owner 说的「类似默认切分那种 preference」） | `generate.pronMode.byEngine`（[GenerateTab.jsx:75](../web/src/components/generate/GenerateTab.jsx)）、发请求时带上 `pron_mode`（`:496`）、那一格开不开（`:751`） |
| `pron` 为 `null` ⇒ 那一格不开，并把理由与「去哪儿补」画在界面上 | [web/src/components/pron/PronPanel.jsx](../web/src/components/pron/PronPanel.jsx) |
| 记法先问名片 `notation`，没有才按语言回落 | 同上（`readingUnit`） |

前端这一格与语言栏**同构**：缺键（老后端）退回今天的行为，`null`（后端明说没有落点）才关并说理由。

---

## 2. 本轮定下的判据（新的那两条）

### ⭐⭐ 2.1 透传面不经过「没有落点就响」这一刀

`/v1/audio/speech` 与流式那两条支**从不发 `pron_mode`**。所以「名片没写 pron 段」在请求没表态时
必须逐字保持今天的形状 —— 把这里改成报错，会让老名片装的引擎突然发不出声音，**而它们今天本来就能出声**。

于是判据收窄成：只有**点名**要 `inline` / `phonemes` 才允许 `PRON_NO_LANDING` 响（[pronDelivery.js:167](../lib/engines/pronDelivery.js)）。
守卫：`pronDelivery.node.test.js` 那条 ⭐⭐ 与端到端的 `pronDeliveryWiring.node.test.js`。

**它留下的那一笔（记下来，别让它消失）**：一台只声明 `modes:["inline"]` 的引擎走透传面时，
带外那份覆盖静默发不出去、声音照旧、平台不响。那归「留痕」补（`applied` / `missed` / 发送档进 `meta.json`），
本轮刻意未做；当前行为已用守卫钉住，改它必须显式动那条断言。

### 2.2 请求的事用请求的状态码说

`PRON_*` 说的是这一次请求（选错档、覆盖落的位置不符、名片没这一格），不是那台引擎的事。
让它走 502 会把人支向「去看引擎日志」，而要改的是界面上那一栏。清单外的问题（`UPSTREAM_REJECTED` 那种）
仍旧走 502 —— 门控只认清单里的 code，不按文案猜。

---

## 3. 四行语种落点 [实测 2026-11-03]

用**项目自己的 python** 跑的：各引擎 `.venv\Scripts\python.exe`，绕开 `lib/util/pythonResolve.js`（它看不见引擎 venv，见 §5）。

| 引擎 | 有没有落点 | 相位 | 参数名 | 值域能否自动 |
|---|---|---|---|---|
| indextts2.5 | 反射入口 `IndexTTS2.infer` 有必填 `lang`，但名片驱动的 `indextts/cli.py` 八个 flag 一个语言都没有 ⇒ `in_declared_entry=false` | call | `lang` | ⛔ 不能（choices 是非字面量）⇒ `needs_human=true` |
| spark-tts | 没有：CLI 九个 flag 与 `SparkTTS.inference()` 都无 | — | — | — |
| fish-audio | 没有：整个包里搜不到 `prompt_language` / `language` | — | — | — |
| GPT-SoVITS | 有 | call | `text_lang` | 名片里带标签的值表（`engines/gpt-sovits/manifest.json:150`） |

⚠️ **GPT-SoVITS 那一行不是 python 探测出来的**：那台目录里没有 `.venv`，它是 HTTP `/tts`，
所以那一行来自名片与接口 [读码]。别把它和前三行的证据等级混成一档。

原始输出太大没进仓库，节选留在 `tools/engine-wizard/test/` 的四份夹具 json 里，每份的 `_note` 写了完整条数与节选理由。

### 3.1 按「名片只填三类」复核这一格 [读码 2026-11-03]

Owner 给的判据：名片要填的东西只有三种 —— ① 这个参数对应平台哪个必填；② 不是必填，那是不是平台的拓展功能（`language` 是）；③ 既非必填也非拓展，那就是这台引擎的参数，放 common 还是 advanced。
对下来平台里已经有这三类的现成位置，不需要第四个：

| 类 | 现成的位置 |
|---|---|
| ① 必填 | `call.bind` 那四个槽位（`lib/engines/hostProfile.js:45`） |
| ② 拓展功能 | 平台词表本身：`lib/engines/payload.js:12-13` 的 CORE / OPTIONAL 两组就是「必发」与「空值不发」的分界。⚠️ 数完发现和 Owner 那句「`language` 是拓展功能」不在同一层：`text_lang` 在 **CORE**（哪怕值是空串也发，[实测 2026-11-04] 读码），OPTIONAL 是 `aux_reference_audio` / `speed` / `seed` / `media_type` / `streaming` 那五个。CORE 也还要过 `maps`，名片没映射那个词就整个跳过（§8 第 9 行）⇒ 「必填」在 payload 这一层的真话是「名片认得就必发」 |
| ③ 引擎私有参数 | `params.schema` 格子 + `tier: common\|advanced`（`lib/engines/profile/paramSchema.js:207`）；select 格子本来就能带 `choices`（`:125-166`） |

**「language 是不是用 `--` 传递的」逐台答**（一手材料：`tools/engine-wizard/test/` 四份夹具 + `engines/gpt-sovits/infer/`）：

| 引擎 | 语种怎么进来 | 值域能否自动 |
|---|---|---|
| indextts2.5 | 是 `--`：上游 argparse 有 `--lang`（dest `lang`、default `ZH`、choices 是非字面量） | ⛔ argparse 给不出，`Literal` 也没有 |
| spark-tts / fish-audio | 没有落点：CLI 九个 / 四十六个 flag 里都搜不到语种 | — |
| cosyvoice2 | 没有落点：反射 call 七项里没有语种 | — |
| GPT-SoVITS | 不是 `--`：HTTP body 的 `text_lang`（`engines/gpt-sovits/manifest.json:207`），运行期 `assert text_lang in self.configs.languages`（`engines/gpt-sovits/infer/TTS.py:1287`） | 值域是引擎源码里的字面列表：`v1_languages` 6 项 / `v2_languages` 13 项（`TTS.py:306-307`） |

三条硬伤，都在这一刀范围内，**尚未修**：

1. **名片手抄的值表已经过期**：`engines/gpt-sovits/manifest.json:150-161` 抄了 6 个值，引擎自己认 13 个 ⇒ 界面上选不到 `auto` / `zh` / `ja` / `yue` / `ko` / `auto_yue` / `auto_zh_ja` 这 7 个合法值。这不是手滑，是「种类表进口片」的必然结果：上游换版本，名片不会跟着换。
2. **`--` 那一档今天根本送不出去**：`lib/engines/profile/languages.js:64` 只核 `language.param === maps.text_lang`，但 cli/python 形态的请求体白名单是 `lib/engines/host.py:1209` 的 `CORE_KEYS \| call_time \| load_time`，而 python 侧那份 `CORE_KEYS`（`host.py:1032`）没有 `text_lang`。跑 `assembleEnginePayload` 对一台 `maps.text_lang = "lang"` 的 cli 名片，拼出来是 `{"text":…,"lang":"ZH"}` ⇒ 宿主回 `unknown parameter(s): lang` 400。真正把值拼成 `--lang ZH` 的是 `call.args.lang` + `params.call_time`（`host.py:266-301`）。⇒ 那道一致性校验对 cli 形态是「两处一致、照样送不出去」的假通过。
3. **探测拿到过第三种值域来源，被这一刀自己扔了**：`lib/engines/reflect_params.py:148-164` 会从 `typing.Literal[...]` 注解里摘出 `literal_choices`，而 `tools/engine-wizard/core/langProbe.js` 的 `reflectParams()` 只留 `kind.kind`。⇒ `langProbe.js` 头注释里「值域只能来自 argparse 的字面 choices」这句写严了。

收窄的形状（等 Owner 点头再动代码）：`language` 段整个退场 —— `param` 归映射（HTTP 是 `maps.text_lang` 那一行，cli 是 `call.args.<key>.flag` + `params.call_time`），`choices` / `default` 不再进口片；语言栏开不开的判据改成「这条映射在不在」。值域归探测，三个来源按能否自动排：argparse 字面 `choices` → `Literal` 注解 → 引擎源码里的字面列表（GSV 那种，反射目前不读类属性，可加）。三个都拿不到 ⇒ **待 Owner 定**：那一栏不画，还是画一个平台通用码的下拉。倾向不画、走向导 `needs_human` 那一次点击，理由是「值被静默丢掉」那一类错已定过要消灭。（⚠️ 这句已被 §3.4 按 21 台 CLI 的数改掉：19 / 21 真有 flag 的引擎拿不到闭集，不画等于把语言栏从绝大多数引擎上撤掉。）

---

## 3.2 三条识别通道的现状与市面形状 [读码 + 外部调研 2026-11-03]

| 通道 | 有没有 | 落在哪 |
|---|---|---|
| CLI argparse | 有 | `tools/engine-wizard/core/cliHelp.js:177`（flag / dest / required / default / choices / type）+ `cliDraft.js:50-64`，`langProbe.js` 的 wired / unwired 就是「名片 `call.args` 声明过没有」 |
| python 反射 | 有 | `lib/engines/reflect_params.py:340`，在引擎自己的 venv 里 import 类读签名 |
| HTTP 请求体 | **没有** | 向导与宿主里搜不到任何 pydantic / openapi / `BaseModel` 抽取（grep 零命中）。GSV 那一行来自名片与读码，不是探测 |

**语种落点其实有四型**（外部调研 15 台自托管 HTTP 引擎）：一个请求体键（GSV `text_lang`）· 一个 flag（indextts `--lang`）· 换端点（CosyVoice `cross_lingual`，[实测 2026-11-04] 克隆那份确认它同时也是**换方法**：`inference_cross_lingual` 是 `cosyvoice.py:105` 上的一个并列方法，全文没有任何 `--lang`）· 音色名或模型路由（Kokoro 音色名首字母、MeloTTS 按语言装模型、sherpa-onnx 绑在加载配置）。前两型平台现在能表达，后两型改的是 URL / argv 模板而不是一个值。

调研里另外三条数：8 / 15 台**根本没有按请求的语种落点**；GSV 是唯一把「文本语言」与「参考音频语言」分两格的；值域几乎不用 `typing.Literal`，而是运行期拿引擎自己的常量核对 —— GSV `configs.languages`（`engines/gpt-sovits/infer/TTS.py:306`，`assert` 在 `:1287`）、Kokoro `pipeline.LANG_CODES`、Chatterbox `SUPPORTED_LANGUAGES`、XTTS `config.languages`。⇒ 值域的可测来源是「在引擎 venv 里 import 那个常量」，反射本来就已经在 import 那个类。

**一个键只能有一个入口**：GSV 名片的 `text_lang` / `prompt_lang` 都不在 `params.schema` 那 16 个键里 ⇒ 语种今天没有重复表达；但 `speed_factor` 既被 `maps.speed` 指着、又带着一个 `tier: "common"` 的格子，而 [`web/src/lib/engines.js:160`](../web/src/lib/engines.js) 的 `fieldsForTier` 只按 tier 过滤、不看 `mapped_keys` ⇒ 语速今天在界面上画两处。语种这一格按「落点不再作为通用格子重复出现」的判据走；语速那一笔不属于这条线。

---

## 3.3 语种与读音是同一格的两半，判据要换成「有没有逐段覆盖的入口」

Owner 点出来的不对称：语种是「整条文本一个值」，读音是「按文本位置一组值」⇒ 差别不在字段多少，在**载体**。所以 `--lang` 好解、逐音素难解，是同一个 argv 通道对这两种形状的亲疏不同。

GSV 是这条判据的现成证据：`pron_overrides`（按段换读法）与 `lang_overrides` + `auto_base_lang`（按段换语言）成对出现，全是带外 body 键，而且 `pron_overrides` 连平台词都不是（`lib/engines/profile.js:335` 写明它从 `payload_keys` 派生）。⇒ 该立的判据不是「这台引擎有没有 `--lang`」，是「这台引擎有没有一个收**逐段覆盖**的入口、入口是什么形状」：文本内联 / 覆盖文件 / 音素输入 / 根本没有。

**cli（每请求起一次进程）形态下，三档投递的落点是 2 : 1**

| 档 | 落点 | 要不要新机制 |
|---|---|---|
| `inline` | 只改发出去那段文本，走 `call.bind.text` 那一个词 | ⛔ 不要。出口已在 `lib/server/synthesis.js:73`，三条发送支都过它 |
| `phonemes` | 同上，多的只是一个布尔开关（`call.args.<k>.style = "boolean"`，让上游停止读原文） | ⛔ 不要 |
| `overrides` | 要「文本之外再送一份数据」。argv 三种形状都不体面：`repeat` 每条一个词、`join` 撞分隔符（资产注释那一刀刚为反引号换过控制字符哨兵）、JSON 串撞 Windows quoting 与 CreateProcess 32767 字符上限 | ✅ 要一个**输入文件**槽位 |

文件这条路的先例平台已经有了，只是方向反着：`lib/engines/host.py:548-556` 每请求 `tempfile.mkstemp` 造 out_path、作为 argv 里的一个词递出去、finally 里 unlink。缺的是把它反过来用（平台写入 → 递路径 → 合成后清）；`BIND_SLOTS` 今天只有 `text / ref_audio / ref_text / output_path`（`lib/engines/hostProfile.js:45`）。

**已定的范围**（Owner 表态前我先按这条写）：cli 形态的 `overrides` 判「没有落点」并在界面上说清理由，不替上游造它没有的通道 —— 调研的 15 台自托管引擎里没有任何一台带「收读音覆盖文件」的 flag（GSV 那一档是 HTTP body）。等真出现一台，再接一个输入槽位，一刀够。`lang_overrides` 同理：今天只有一台且是私有键，升成平台词要等第二台。

---

## 3.4 CLI 侧外部调研回来的数（21 台，一手源码）

| 数 | 值 | 后果 |
|---|---|---|
| 有语种 flag 的 | 6 / 21 原始计数（indextts 2.5 `--lang`、kokoro `-l/--language`、MeloTTS `--language`、kokoro-cli `--lang`、XTTS `--language_idx`、sherpa `--kokoro-lang`）。⚠️ 按 §3.4 末那三条判据复核后**降到 5 / 21**：indextts 2.5 的 `--lang` 只在上游演示入口 `python -m indextts.infer_v2_5` 上，平台这张名片跑的 `indextts.cli_v2 synth` 全文没有语种落点（§3.7 [实测 2026-11-04] 本机源码） | 语种落点是少数派功能，不是默认栏 |
| flag 带**闭集** choices 的 | **2 / 21**（kokoro `choices=["a","b","h","e","f","i","p","j","z"]`、MeloTTS `click.Choice(['EN','ES','FR','ZH','JP','KR'])`） | 「值域自动拿到」是例外；名片手抄值表没有制度基础。⚠️ 但「拿得到」不只这一条路：本机那台的闭集在它自己的常量里（`indextts/utils/tokenizer.py:11` 的 `LANGUAGES`，106 个码，venv 里 import 得到），flag 上看不见 ⇒ 探测要多一路，见 §3.7 |
| 互不兼容的词表 | 5 套（whisper 式小写码 + `zhen` / espeak 单字母 / 大写模型键 / 区域标签 `en-us` / coqui 码） | 平台不翻译这条判据保得住，反过来做才是要命的 |
| flag 上声明 `required=True` 的 | **0 / 21** | indextts 2.5 的 python 侧 `infer(lang)` 必填被它演示入口的默认值 `"ZH"` 盖住（`infer_v2_5.py:1068`，[实测 2026-11-04] 本机源码）⇒ `wired / unwired` 那一分层量的正是这个；认不出的码还被静默换成 `common`（`tokenizer.py:173-177`） |
| 有「读音覆盖文件」flag 的 | **0 / 21** | §3.3 那条「cli 形态 overrides 判没有落点」现在有数了 |
| 有音素输入布尔开关的 | GLM-TTS `--use_phoneme` | §3.3 那句「phonemes 档多的只是一个 `style="boolean"` 开关」是实机形状，不是推理 |

**两个假阳性实例**（识别那一档必须加判据的原因）：edge-tts 的 `-l` 是 `--list-voices`，不是语言；sherpa-onnx 的 `--kokoro-lang` 上游自己写着「deprecated and ignored，语言由 lexicon 文件决定」——名字命中、argparse 形状也命中，而这个 flag 改不了输出。⇒ 判据三条都要成：名字命中规则表 + 在 `call.argv` 真跑的那条入口上 + help 原话说的是被合成文本的语言；`needs_human` 那一次点击在 19/21 上是常态而不是失败。

**换端点那一型在 CLI 上有家**：CosyVoice 的 grpc client 是 `--mode choices=['sft','zero_shot','cross_lingual','instruct']`，而平台已经有 `call.methods` + 请求里的 `method`（`lib/engines/host.py:1046 resolve_method`）。⇒ 「跨语种=换方法」不需要新字段，method 轴已经接住了。

⚠️ 这一型现在有一手依据了（[实测 2026-11-04] 克隆那份，HEAD `074ca6d`，见 §3.6）：`runtime/`、`webui.py`、`example.py`、`examples/` 里 `--lang` / `--language` **零命中**，语种是**按方法选死**的 —— `inference_cross_lingual`（`cosyvoice/cli/cosyvoice.py:105`）自己就不读原文语种，与 `inference_zero_shot` / `inference_instruct2` 并列。⇒ CosyVoice3 名片的「多语言那一列留空」不是漏填，而是这台确实没有按请求的语种落点；它的语种落在 `call.methods` 那根轴上。

**改掉上一轮写下的那条**：§3.1 里「值域三个来源都没有 ⇒ 那一栏不画」不能成立——按这个数，19 / 21 台真有 flag 的引擎都会失去语言栏。换成三态：闭集 ⇒ 下拉；自由串 ⇒ 输入框，带 help 原话与默认值，并写明「这台引擎没声明合法取值，填错可能不报错」（IndexTTS 2.5 的 `lang_to_token` 拿不到匹配就静默落 `"common"`，是这种错的第一手实例）；没有落点 ⇒ 那一栏不画。

---

## 3.5 逃生口已落地：语言栏 = 一个「候选 + 可打字」的控件（Owner 定 2026-11-04）

Owner 的原话是「你就要不要留个逃生口得了，就是用户自己输入得了，同时有下拉和输入那种框，是不是就解决了」，前提是他上一句钉的「不改变布局」。§3.4 那个数解释了为什么需要它：21 台 CLI 里只有 2 台的 flag 带闭集取值，其余 19 台按名片声明画不出可用的下拉，而它们里已有 6 台真的收语种。

| 定下的 | 落地形状 |
|---|---|
| 一个控件，不是「下拉旁边再摆一个输入框」 | `<input type="text" list>` + `<datalist>`，先例是 `web/src/components/common/ParamField.jsx` 里 `allow_custom` 那一支。两个控件表达同一个值时用户会两边都填，而平台只能发一个 |
| 不改布局 | 宽度从 `width:'auto'` 改成写死的数字（`LANG_BAR_INPUT_STYLE`）。auto 时长取值能把这一排挤到换行；定宽之后长值在框内滚动，这一排的几何与只用预设取值时一致 |
| 打过的记住 | `usePersistentState('generate.customTextLang.byEngine')`，按引擎分开，附在名片声明的取值后面。它只是候选表的一截，不参与校验，也不改变发出去的值 |
| 什么时候算「打完」 | 回车与失焦。打字途中的半途字符串不记。清空退回初值：语种这一格没有「不设」这一项 |
| 说了什么 | 值不在名片声明的取值范围里 ⇒ 那一行下面补一句「按打进去的样子发给引擎，认不认由引擎决定」；名片根本没声明取值范围 ⇒ 另一句。三态判据在 `languageBarNote()` |
| 留痕 | 没新增通路：值仍走 `cfg.text_lang`，于是缓存指纹与配方照旧收它（§2.1 那一笔不在这一刀里） |

**这条仍然是地板，不是主路**：平台不校验、不翻译、不猜大小写，填错的症状是引擎在推理那一刻拒绝（或像 IndexTTS 2.5 的 `lang_to_token` 那样静默落 `"common"`）。真正的修法还是 §3.2 那条探测线补上值域，逃生口只是让「值域拿不到」不再等于「这一格没法用」。

**这条判据已作废，见 §3.6**：本节上一版写的是「逐字 / 音素级发音是 GSV 专属，21 台 CLI 里 0 台有读音入口」。Owner 与 hark 复核指出漏了两台，一手材料核实后确认漏的是 **CosyVoice 3** 与 **IndexTTS 2.5**，两台都支持逐字校准，走的是文本内联而不是带外键。当时那句里成立的部分只剩「**带外**（单独一个键或文件收逐段覆盖）入口 0 台」——那一条按夹具仍然成立；错在我把带外的零当成了逐字校准的零。

**刻意留在下一刀**：`TARGET_LANG_OPTIONS` 在 8 个组件文件里被引用 13 处（BrokerTab / ContextRow / RecipeCard / RecipeModelRebind / Dialogs / compareConstants / ReferenceCompareTab / GenerateTab，`grep -c` [实测 2026-11-04]），解绑它要连自动语种判定一起动，不在这一刀里顺手改。

---

## 3.6 逐字读音按一手源码复核（Owner 指出侦察缺口，2026-11-04）

一手材料两处都到齐了。**indextts2.5 的源码本机就装着**：真实仓库 `D:\Project\tts_broker_openai_compat\engines\indextts2.5`。**CosyVoice3 本机没装，但上游可以克隆下来读**：Owner 点这条（「而且没有源码，你就不能克隆下来看一下吗」）之后，`https://github.com/FunAudioLLM/CosyVoice` 已浅克隆到 `C:\Users\User\.qoder\scratch\upstream\CosyVoice`，HEAD `074ca6dc9e80a2f424f1f74b48bdd7d3fea531cc`（2026-05-26）。本节上一版写「那两台引擎没装」把 CosyVoice3 那一半停在 README 上，是错的 —— 我把「本机有没有装」当成了「能不能拿一手材料」。

| 引擎 | 逐字校准的写法 | 值域从哪来 | 对上是平台哪一档 |
|---|---|---|---|
| Fun-CosyVoice 3.0（`Fun-CosyVoice3-0.5B-2512`，克隆读） | 把那个字**换成括号串，一个音节成分一个括号**：`[j]` 声母 + `[ǐ]` 带调韵母 = 「给(jǐ)」。Owner 那条不带调也成，因为 `[i]` 同样在表里 | **闭集，从克隆源码逐个数出来**：克隆那份 `cosyvoice/tokenizer/tokenizer.py:274` 的 `CosyVoice3Tokenizer`，`additional_special_tokens` 在 `:280-307`，共 **272 个不重复**括号 token = 84 个 CMU（大写 + 声调数字 `[AA1]` `[M]`）、**186 个小写拼音**（其中 55 个不带调 `[j]` `[zh]` `[i]` `[uang]`，其余带调 `[ǐ]` `[iào]` `[uǎng]`）、12 个非读音控制（`[breath]` `[noise]` `[laughter]` `[sigh]`…）。CosyVoice2 那份（同一个文件 `:241-257`）**只有那 12 个控制括号，没有任何拼音 / CMU** ⇒ 这条能力确实只在 3.0 上 | `phonemes` 那一档：命中段整段换成读法（[lib/engines/pronDelivery.js:124-126](../lib/engines/pronDelivery.js) 的 else 分支）。用户填成 `[j][ǐ]` 就对了 ⇒ **投递逻辑一行不用改**；但要带一个布尔（见下一段） |
| IndexTTS 2.5（**本机装着**） | `<字\|读音>`。本机源码里就那条正则：`indextts/infer_v2_5.py:39`（尖括号包住、中间一根竖线分「字」与「读音」），`:55-62` 把命中段转成中文用 `SPECIAL_TOKEN_2`、英文用 `SPECIAL_TOKEN_1` 包住读音。本机 README `:354-370`「Pronunciation Control」的例句：`他在银<行\|XING2>里<行\|HANG2>走了半天`（大写拼音 + 声调数字）、英文 `<minute\|M IH1 . N AH0 T>`（音节点分音节）、日语 `<上手\|じょうず>` | `checkpoints/pinyin.vocab` 就在这份安装里（`ls` 过）；README 明写只认词表里的合法拼音，英文音素用 cmudict-0.7b | `inline` + `inline_template: "<{word}\|{reading}>"`。同样**一行不用改** |
| IndexTTS 2.0（形状差异，顺带记） | 没有括号：大写拼音 + 声调数字直接贴在字后面 `做DE5很好…也DEI3做DE2`（本机 `archive/README_INDEXTTS_2.md:438-440` 那段 Pinyin Usage Notes） | 同一份 `pinyin.vocab` | 也是 `phonemes`：那种写法模板给不出，读法由用户按那台的写法填 |
| Fish Audio（**本机装着**，这轮新数出来的第三台） | 分词器里注册了一对特殊标记：`fish_speech/tokenizer.py:19-20` 的 `<\|phoneme_start\|>` / `<\|phoneme_end\|>`，`:43-44` 进 special tokens | 没找到值域文件 | **不能算确认落点**：全仓只命中 tokenizer 自己，没有任何地方构造这对标记（`grep -rn phoneme` 排除 `.venv` 后 [实测 2026-11-04]）。标记在词表里 = 模型认得，但「这台真能不能用」是模型行为，归 §8 第 13 行「问出来的」那一类，不靠我读代码定 |
| GPT-SoVITS（今天唯一真的在走的那条） | 读音不进文本，走带外那份键 | 词典 + g2pW | `overrides`。这一档确实只有它，**上一版那句话只在 `overrides` 上成立** |

**克隆那份还读出两件 README 上没有的**：

1. **那对括号能不能活着走到分词器**。`cosyvoice/cli/frontend.py:127-135` 的 `text_normalize` 里有两处相关：`:132-133` 一旦文本含 `<|` 与 `|>` 就**整个跳过 TN**（上游给自己标记留的后门）；`:149` 的 `remove_bracket`（`cosyvoice/utils/frontend_utils.py:33-38`）只删全角 `（）`、`【】`、反引号与 `——`，**不动 ASCII 方括号** ⇒ `[j][ǐ]` 在中文支上活得下来。但 `:143` 的 wetext 归一化在它之前跑，本机没装 wetext，这一条只能标 **未测**。每个 `inference_*` 都带一个 `text_frontend=True` 形参（`cosyvoice/cli/cosyvoice.py:80,91,105,116,177`），而 `allowed_special` 默认就是 `'all'`（`frontend.py:38,53,84`）⇒ 要绝对保险，名片那一格把这个布尔发成 `false` 就够，平台今天已经表达得出（格子 `style: "boolean"`）。
2. **这台压根没有语种 flag**：`runtime/`、`webui.py`、`example.py`、`examples/` 全文对 `--lang` / `--language` **零命中** [实测 2026-11-04，克隆那份]；跨语是**另一个方法** `inference_cross_lingual`（`cosyvoice/cli/cosyvoice.py:105`）。⇒ §3.2 那句「换端点 / 换入口」那一型现在有了一手证据，而这台的**多语言那一列留空才是对的**（不是漏填，是那一型压根不落在一个值上）。

**本机四张名片的实际状态**（读真实仓库那四份 `manifest.json` [实测 2026-11-04]）：`language` 与 `pron` 两段 **indextts2.5 / fish-audio / spark-tts / gpt-sovits 全都没有**，而且前三张连 `maps` 也没有（GSV 有 `maps`，但没有 `language` / `pron`）。⇒ 界面按今天的门控走，这三台连语言栏都不开；indextts2.5 的逐字校准今天就躺在它自己的源码里，平台一侧没有任何声明接它。这条是「探测出来却没落到名片上」的那一段，比 §8 第 4 行那句错话更要紧。

**漏在哪、为什么必然漏**（三条都是方法上的，不是运气）：
1. **按引擎计数、没按模型版本计数**。夹具里是 `reflect_cosyvoice2.json` 与 `reflect_indextts2.json` / `reflect_indextts2_5.json`，而这两项能力都只在新版本上有（CosyVoice 1 / 2 没有，IndexTTS 1 / 1.5 没有）⇒ 我那份「0 台」的分母是版本折叠过的。
2. **夹具全部从 `--help` 与反射签名派生**，而文本内联的读音标记既不是一个 flag，也不出现在函数签名里（它只是文本字符串的约定），本机那两份 indextts2.5 / cosyvoice2 夹具里 `拼音 / phoneme / 读音 / 发音 / 音素` **零命中** [实测 2026-11-04]。⇒ 探测面结构上看不见这一类能力，只能从上游**源码**与词表文件拿（README 只是索引，本机装着的那份要直接读）。这条对 §3.2 那条探测线是个真缺口：`pron` 那一格的探测要比 `language` 多一个来源。
3. **把「本机装没装」只在自己这条 worktree 查了一遍，又把 README 当成了终点**。worktree 的 `engines/` 下确实只有 `_TEMPLATE` 与 `gpt-sovits`，我就此写下「那两台引擎没装」，转而把上游 README 当成那台的一手材料。两处都错：真实仓库 `D:\Project\tts_broker_openai_compat\engines\` 里装着 indextts2.5 / fish-audio / spark-tts / gpt-sovits 四份完整源码；而本机真没装的那台，**浅克隆一份上游就能读**（CosyVoice 那份 30 秒就到位了，见 §3.6 表里那些数）。⇒ 前两条决定了这类能力**只能**从源码与词表读出来，第三条决定了那份源码要么就在本机、要么一次 clone 就到 —— 「没装」从来不是拿不到一手材料的理由。这是三条里最不该犯的一条：它不是探测面的结构限制，是我的材料面自己收窄了。

**这一节要改的三处口径**：① §8 第 4 行（GSV 专属那句）作废，改成「`overrides` 只有 GSV，`inline` / `phonemes` 各有真引擎」，已落成 §8 第 14 行；② `pron.notation` 今天那份（`pinyin` / `jyutping` / `kana` / `romaji` / `hangul` / `arpabet` / `ipa` / `xsampa`）不够 —— 克隆那份数出来，CV3 的 186 个拼音 token 里 **55 个不带调**（声母与不带调韵母 `[j]` `[zh]` `[i]` `[uang]`）、**131 个带调韵母**（`[ǐ]` `[iào]` `[uǎng]`），所以**一个汉字 = 2 个 token 拼**，而 `arpabet` 那一档在它那儿是**单 token** `[AA1]`；IndexTTS 2.5 相反，整音节带声调数字一个词 `XING2`，英文才是 `M IH1 . N AH0 T` 那种空格/点分音节。⇒ 记法这一格要能说出「一串 token + 各自成员于那份闭集 + 分隔方式」，今天那 8 个词只覆盖了「一串什么字符」，没覆盖「怎么切」；**这条改法已被 §3.8 第二条替掉**（Owner 2026-11-04：投递语法由「样式预设 + 定稿框」承担，`notation` 不动）；③ 值域可枚举这件事对这两台都成立（tokenizer 表 / `pinyin.vocab`），所以 §3.4 那句「只有 2 / 21 台拿得到闭集」的分母同样要按上面三条重算 —— 重算的结果见 §3.7，那条 argv 上的 choices 数不变，但「拿得到闭集」多了一条本机实测成立的来源。

---

## 3.7 本机那份 indextts2.5 源码读到底：两个能力都到不了平台跑的那条 argv（2026-11-04）

§3.6 只核到「这台有逐字校准」。接着往下读，`D:\Project\tts_broker_openai_compat\engines\indextts2.5` 这份安装里有一条更要紧的：

| 读到的事实 | 位置 [实测 2026-11-04] |
|---|---|
| 这台名片今天跑的 argv 是 `python -m indextts.cli_v2 synth` | 本机 `engines/indextts2.5/manifest.json` 的 `call.argv` |
| 那个入口加载的是 **2.0 的类**：`_load_indextts2()` 里 `from indextts.infer_v2 import IndexTTS2` | `indextts/cli_v2.py:1505-1510` |
| `cli_v2.py` 全文对 `lang` **零命中**，`synth` 的 `infer_kwargs` 只带 `spk_audio_prompt / text / output_path / verbose` + 情绪那几件 ⇒ 这条入口上没有任何语种落点 | `indextts/cli_v2.py:579-597` |
| 2.0 的 `infer()` 签名里也没有 `lang`，而且它没有读音正则、`SPECIAL_TOKEN_1/2` 与 `lang_to_token` 各 **0 次**命中 | `indextts/infer_v2.py:371`（对比 `infer_v2_5.py:506` 的 `…, lang,`） |
| 语种和逐字读音两件都在 **2.5 那个模块**里：读音解析 `apply_pronunciation_annotations` / `<字\|读音>` 正则在 `infer_v2_5.py:39`，`lang` 是必填位置参 | `indextts/infer_v2_5.py:39,506`，上游自己的测试 `tests/test_v2.py:215` 就在钉这个函数 |
| 到 2.5 只有两条路：`python -m indextts.infer_v2_5 --lang …`（它自己的 `__main__` 演示入口）或 `webui.py`（`--version {2,2.5}`，默认 2.5，`IS_V25` 决定 import 哪个模块） | `indextts/infer_v2_5.py:1061-1082`、`webui.py:28,97,104-107` |
| 而这张名片的 `verify.imports` 检查的是 `indextts.infer_v2_5` 的 `IndexTTS2.infer` ⇒ **名片的自检指向 2.5、执行指向 2.0**，两套类 | manifest `runtime.verify.imports` vs `call.argv` |

⇒ 结论不是「这台支持、平台没声明」那么轻：**这台今天通过平台那条 argv 既拿不到语种落点、也拿不到逐字读音**，两个能力都在，只是不在跑的那条入口上。§3.6 那句「投递代码一行不用改」仍然成立 —— 改的是名片的 `call.argv`，不是平台的投递。

**值域这件事在这台上是三份表，不是一份**（对 §3.1 / §3.4 那条「名片要不要放取值范围」是新材料）：

| 来源 | 规模 | 形状 |
|---|---|---|
| 上游自己界面的下拉：`webui.py:813-815` 的 `choices=["ZH","EN","JA","AR","ES"]`，默认 `ZH` | **5** | 硬写在界面里，注释说 v2.5 需要每条例句的语种 |
| 分词器那份真词表：`indextts/utils/tokenizer.py:11` 的 `LANGUAGES`，逐条数出来 **106** 个码（`zh` `en` `ja` `es` `fr` `de` `ko` `yue` `common`…） | **106** | 引擎 venv 里 import 得到的常量 ⇒ §3.4 预测的第三条探测来源在本机实测成立 |
| 推理里真做分支的那几档：`infer_v2_5.py:696-716` 按 `['zh','zhen','en']` / `['ja','es']` 选归一化与读音支 | **4~6** | 决定「填了这个值这台真会走不同路」 |

三者互不相等，而且 **`--lang` 是 `type=str`、没有 `choices`**（`infer_v2_5.py:1068`），认不出的码在 `tokenizer.py:173-177` 被静默换成 `common` ⇒ 打错不报错这条在本机有源码级证据，不是推测。平台的判据（§3.4 末那三条：名字命中 + **在 `call.argv` 真跑的那条入口上** + help 说的是被合成文本的语言）在第二条上判死这台，所以 §3.4「有语种 flag 的 6 / 21」里 indextts 2.5 那一台要撤下 ⇒ 剩 5 / 21。`2 / 21` 带闭集 choices 那行不动（那条 argv 上压根没有语种 flag，谈不上 choices）。

**那一列谁填、填了平台做什么**（Owner 2026-11-04 的口径：「他只要在多语言那一列填上 `--lang` 也好，`--language` 也好，那我们就把前端的能力开放就行了」）：名片上填了，语言栏就开；flag 叫什么由写名片的人按他那台真跑的入口写。平台**不加**「这条入口认不认这个 flag」那一层门控 —— 那张格子表（`call.args` 那一圈）里语种那一格填上 `--lang`，请求就带 `--lang`，语言栏同时开；这台今天那一格是空的。本节上一版那句「接法三选一待 Owner 定」撤下：那是拿名片填写的事去要人拍板。

---

## 3.8 Owner 定的两条口径：混说靠项目已有的切段合成，读音靠一个「发给引擎的那份」定稿框（2026-11-04）

原话两条，逐字留在这里，后面所有实现按这两句验收：

> 多语言混合主要是通过切分和分段的形式进行，不依赖引擎本身，只要有多语言能力即可兼容。具体做法是：只需要把各种语言框选后，这些语言就会分段发给引擎，后端合成后再拼起来。但是这样又损害了模型本身能力，因此我们语言栏加上一个 No Set 的选项，中文叫"不指定"，意思是完全不再传 `--language` 这个字段了，拼 CLI 的时候，如果选中这个选项，就不传这个 argv 了。

> 音素级发音完全可以照搬现有前端的实现，但是逻辑略有不同，因为每家不一样，具体做法复用完前端后，再进入一个校对框，这里面的内容就是马上要发给引擎的字段了，不管是 `<字\|拼音>`，还是用 `[声母]+[韵母]` 代替字，都完全可以实现（我们也可以预设几种这样的样式）。

### 第一条：三步顺序 —— 按语种第一次切段 → 按长度第二次切段 → 音素级进 `text`

先把这个词订正掉（Owner：「我们说的切是因为太长了，引擎合成长音频很难，所以要切段合成这种的切」）：**「切」= 切段合成**，它存在的原因是文本太长、引擎一次吐长音频很难，**不是按语种造边界**。我前两版把「缺切分依据」和「`HanFinalPreview` 那批语种族就是切分」当成这条，都不对。这条流水线在码里逐处是：

| 环节 | 在哪 | 今天怎么触发 |
|---|---|---|
| 切不切、拼不拼 | [synthesisService.js:215-216](../lib/services/synthesisService.js)（`shouldSplit` / `shouldConcat`） | 请求里 `split`、`concat` 不为 false |
| 一段多长——请求带就用请求的，没带才轮到名片 | [synthesisService.js:222](../lib/services/synthesisService.js) `softLimit = max(10, max_chars \|\| engine.max_chars)` | **长度是唯一判据**；界面那格默认 30 且总会带上（`GenerateTab.jsx:66`），名片值走的是不带的那条路（OpenAI 端点、脚本调用） |
| 段间静音 | `:223` `silenceMs = min(2000, max(0, silence_ms \|\| 300))` | 拼接时插入 |
| 反方向那一支：整段交引擎自己切 | `:220` `engine_batch` + `:328-350` 一次 `generateOneSegment(text, ...)` | 引擎内部按 `text_split_method` 切块并行跑；Node 侧没有逐段文件，拼接与 `silence_ms` 都不适用 |
| 怎么切 | `:353` `splitJapaneseText(text, { softLimit, hardLimit: softLimit * 2 })` | 按长度与标点下刀，**不看语种** |
| 每段一次独立请求 | `:360-390` 循环体：`:372` 逐段 `generateOneSegment(segText, segmentCfg, ...)`，产物 `seg###.wav` | 这才是「分段发给引擎」 |
| 段内坐标换算 | `:364` `remapOverridesForSegment` → [positionOverrides.js:27-40](../lib/util/positionOverrides.js) `remapLangOverrides` | 整段上的绝对 `@N` 换成该段的段内坐标；语种覆盖**已经**在走这条路 |
| 后端拼接 + 段边界 | `:420` `concatWavFiles(segFiles, combinedPath, silenceMs)`、`:426` `computeSegmentBounds` | 这才是「合成后再拼起来」，边界给波形预览画分隔线 |
| **界面上的这一刀**（Owner 说的「前端不是有切分嘛」就是这一处） | [GenerateTab.jsx:831-851](../web/src/components/generate/GenerateTab.jsx)：「Split long text」勾选 + 每段字符数（10–200，默认 30）+ 「Concatenate」+ 段间静音，随请求发出（`:485-486`）；`:742-743` 「Estimated chunks」实时估算；`:848-851` 「文本（N 字符）将被拆分为每段约 X 字符的片段」 | ⇒ 切段合成在界面上是**用户看得见、可开关、可调长度的一格**，产物侧还有 `Combined (N segments)` / 段边界波形（[RecentGenerations.jsx:21-28](../web/src/components/generate/RecentGenerations.jsx)、[GenerateBits.jsx:68](../web/src/components/generate/GenerateBits.jsx)） |

所以 Owner 这句做法的落点是**复用这条流水线**：段带着自己那份 `text_lang`（值从名片声明的取值范围里选）逐段发，回来还是走现成的 `concatWavFiles`。引擎那侧不需要自持混说，只要有一个按请求的语种落点——「只要有多语言能力即可兼容」就是这一句。

Owner 同日把这个顺序定死了（原话）：

> 你混排的时候，不就是第一次切段吗？然后每一段再自动第二次切段（防止某些太长了），不就行了吗？音素级的时候，就已经是切段之后了，顺序就是 混排（第一次切段）→ 第二次切段 → 音素。那不就顺利把 Text 这个字段按音素级发音传进去了嘛

⇒ 三步：**第一次切段按语种**（框选出来的连续语种族各成一段）→ **第二次切段按长度**（每个语种段再套现成那把 `softLimit` 的刀，防止某段太长）→ **音素级**。我上一节列的那两条「待定」被这个序直接消掉：第一次切段与长度无关，一句短句混排照样出两段；而「段内单一语种」是第一次切段的定义，不存在「一段里多种语种怎么办」。

同日 Owner 补一条，把第三步的**界面粒度**定死（原话）：

> 但是第三段看起来不是应该是段级的，相当于不要让用户分段编辑，还是一体的，这样才是符合用户心智模型的，但是传进去的时候，那我们就得分段了

⇒ 音素级那一步给用户的是**一体的整篇**，切段只发生在发给引擎之前。于是执行序是：**整篇定稿（标记展开）→ 按语种切 → 按长度切 → 逐段各带语种发 → 拼**。⚠️ 我上一轮写的「第三步零改动、投递天然是段级」被这条替掉：段级投递做出来的东西没法是一体的，用户面前是一体的，就得先在整篇上投一次。

按这一序逐步对现状 [实测 2026-11-04 读码]：

| 步 | 要什么 | 码里已有 | 差什么 |
|---|---|---|---|
| 1 按语种切 | 原文按框选折成连续语种族，各成一段 | 只有那份分配本身：`buildLangOverrides` 发 `lang_overrides`、后端 `remapLangOverrides` 换算坐标 · ✅ **2026-11-04 折族那一步已落纯函数**（[lib/server/langRuns.js](../lib/server/langRuns.js) 的 `buildLangRuns`，码点下标、空白族并进前一族、族内不判长度） | ✅ **接线已落（同日第 2 刀，[实测 2026-11-04 跑过守卫]）**：折出的族在 `splitJapaneseText` 之前喂进去，产物仍然是一条扁平的段序列。`langRuns.js` 一行没改 |
| 2 按长度再切 | 每个语种段各自过 `softLimit` | `:353` 切 → `:360-390` 逐段一次请求 → `:420` 拼 → `:426` 段边界，整条现成 · ✅ **第 2 刀把调用序改成「每族各一刀」**，段序列汇平后交给现成的拼接与段边界（拼接仍然只有一次） | 仍欠一条：**标记 token 当原子**（`:351` 那条硬要求）没做——它属于第三步那一刀（今天标记还不进文本，所以这把刀现在切不到东西）。另：**整段一次生成那一支已让路**（族数大于一时连 `split:false` 与 `engine_batch` 一起让），代价见本节末「让路换来什么」 |
| 3 音素进 `text`（一体的） | 用户在**整篇**上定稿，那份定稿就是发出去的内容；切段只发生在发送前 | 改写本身现成：`deliverText`（[synthesis.js:73](../lib/server/synthesis.js)）→ `canonical.text = delivered.text`（`:77`），绝对 `@N` 由 `remapPronOverrides` 换算（[positionOverrides.js:73-93](../lib/util/positionOverrides.js)）。**但它今天坐在段级**：逐段 `generateOneSegment`（`:122-123`）各调一次 | ~~**投递点要从段级上移到整篇一次**，且只投一次（否则标记套两遍）；切段与坐标改按定稿文本算~~ **作废（2026-11-05 Owner：「音素只是展示的方式，本身不直接参与切分」）**：就保持坐在段级。整篇的那一体只活在界面（定稿显示），发出去时逐段各自展开；这一格欠的只剩 3d 那个「单选的格式选择器 + 定稿显示」 |

一处要新加的东西，量出来是具体的：今天**每段带的语种是同一个全局值**。`remapOverridesForSegment` 返回的是 `{ ...cfg }`，只换 `lang_overrides` 与 `pron_overrides` 这两个键（[positionOverrides.js:73-93](../lib/util/positionOverrides.js)），`cfg.text_lang` 逐段不变 ⇒ 要加的是**每段一个 `text_lang`**。

> **每段那个取值从哪来 —— Owner 2026-11-04 定（原话）**：「**用户自己设置，zh，ja，yue自己可以映射到其他字段**」。
> 按这句落地的是两条：
> - **平台不换算。**平台不建「`yue` 该写成 `all_yue` 还是 `--lang yue`」这种家族表，也不拿 `normalizeLangFamily` 那一类剥前缀的规则去猜那台引擎的写法 —— 那种规则在本仓里已经有过一次教训，记在 [lib/engines/profile/languages.js](../lib/engines/profile/languages.js) 开头：「前端原先写死六个值（`auto_zh_ja_yue` / `all_zh` / …），那是某一台引擎的 mode 串」。
> - **值是使用者自己设的**，落到哪台引擎的哪一个字段上，走名片自己声明的那份映射（`language.param` + `maps` + 取值范围那三格，§7 第 3 条的「填了就开栏、平台不门控」照旧）。⇒ 界面上那一族的语种要**从这台引擎声明的取值范围里选**（前端已有的 `languageChoices`），而不是把平台词 `zh` / `ja` / `yue` 硬塞成一个引擎可能不认的取值。这条属于前端那一刀，见本节末。
>
> 顺带把一件此前挂着的事**指了方向但没有结掉**：§5 / §7 第 5 条那条「出口 `SPEECH_LANG_ALIAS` 走名片驱动还是纯透传」，按这句应当是**纯透传 + 名片自己映射**；那张表在的是 `/v1/audio/speech` 那个出口上（外部客户端发的 `language`），与切段是两处，**要不要一并撤仍等 Owner 点头**，我不在这刀里替它动。


一体定稿带出来的第二条硬要求：**切段不能把标记切破**。`splitJapaneseText` 的形状是按句末标点断句 → 贪心装箱到 `softLimit` → 单句超长先在软标点强切 → **仍超 `hardLimit` 就按字数硬切**（[lib/server/text.js:4-5](../lib/server/text.js)）。最后那一刀落在 `<字|拼音>` 这类 token 中间，引擎收到的就是一半标记 ⇒ 两把刀（按语种、按长度）都要把标记 token 当**原子**，装箱预算按 token 长度算，而不是按原始字数。

长度这一头反而被这个序保护了，我上一轮写反了：切段发生在标记展开**之后**，`softLimit` 量的就是真正发出去那份文本，不存在「原文 30 字、发出去 60 字」那种隐性超限；`pronDelivery.js:20-22` 记的那个变长代价，现在变成切段的输入而不是超出的理由。

顺带两处确认不用改：缓存是 payload 现拼现指纹（[synthesis.js:131-135](../lib/server/synthesis.js)），语种进了 payload 就自动进指纹，段与段之间不会错认复用；`overrides`（带外那档）不进文本（`pronDelivery.js:175-178` 原样返回），一体的定稿框里那一路显示的就是原文本身。

代价照旧：段数比今天多，拼接次数与段间静音（`silence_ms`）的听感差距得真机听（本机无 GPU ⇒ 测不了那一档）。两支并存也不变：框了语种才走第一步，没框就整段交引擎自己混（GSV 今天这一支，靠 `auto_zh_ja_yue` + `lang_overrides`）。界面上那份「最终预览」的语种族（`HanFinalPreview`）今天只是一份显示；第一步落地后它正好可以改成预览那批真实段，但那属于显示层，不是这条链路的输入。

**因此「不指定」必须能按段带，不能只是一个全局请求值** —— 同一次合成里，中文那段带 `zh`、英文那段可能就是不指定。这一条是我此前没写过的形状，落点在下面那张表第一行。

### 第 2 刀后端接线落地（2026-11-04，代码在 [lib/services/synthesisService.js](../lib/services/synthesisService.js)）

`langRuns.js` 一行没改，改的是它下游那一步的调用序。四处落点：

| 落点 | 形状 |
|---|---|
| 折族 | `buildLangRuns(text, cfg.lang_overrides)` 在两个分支之前跑一次，族数大于一记作一个布尔 |
| 整段那一支让路 | 条件从 `!shouldSplit \|\| engineBatch \|\| text.length <= softLimit` 变成「上面那三条成立**且**恰好一族」。让路的日志单独一行（拿着多段结果去查「开关没生效」的人会先怀疑错地方） |
| 第二次切段的输入 | `splitJapaneseText` 从「整篇一刀」改成「每个语种族各一刀」，产物 append 进同一个数组 ⇒ 一条扁平段序列，`concatWavFiles` 与 `computeSegmentBounds` 读的形状一字未动 |
| 每段一个 `text_lang` | `remapOverridesForSegment` 之后，段所属那一族的写法盖进 `segmentCfg.text_lang`；族是 `null`（没框的位置）就留全局那个值 |

三条判据是按「不许改今天」写的，都有测试钉住：

- **恰好一族 ⇒ 逐字节照今天**：一个框选都没有，或者整篇框成同一个写法，都不进混说那一条路。第二种情况特别记下：那一族的写法**不**拿去覆盖 `text_lang`，语言栏那个值才是那一段的语种（引擎自持混说那一支的边界就钉在这里）。
- **平台不换算落到段上**：段值逐字等于那一族框的写法，`zh-CN` 与 `全部中文` 这种照发（取值词表属于名片与界面那一格，属于第 2 刀前端那条待办，见 §7 第 12 条末）。
- **「不指定」能按段带**：段值是那个记号时，`buildTtsPayload` 拼出来的请求体里**那个键整个不存在**。这条是端到端跑出来的（假投递 + 真 `buildTtsPayload` + 一份最小假名片），不是读 payload.js 读出来的。

留痕：`meta.lang_runs`（族边界与语种）只在族数大于一时写，没折出多族时 meta 的形状与今天一致；返回的 `segments` 每段多带一个 `text_lang`。

**接线时数出来的一条新事实（未修，属下一刀或待表态）**：汉字选择器只框汉字，所以**没框的标点会自成一族**。`你好。世界` 里 你/好 框 `zh`、世/界 框 `ja` 时，折出的是 `你好` / `。` / `世界` 三族 ⇒ 中间那一族过一次按长度的切段只能产出一段只含句号的投递，外加一段拼接空隙。`langRuns.js` 只把**纯空白**族并掉是它的既定形状（注释写着为什么不判长度），所以这条不在这一刀顺手改：并标点族属于折族那一层（要动那个文件），把短段并掉属于长度与名片取值范围那一层。要么 Owner 定「标点跟着左邻」，要么在段序列上并掉过短的段（那要名片给一个「这台收不收那么短的段」的依据）。这条验收时我自己在盘上跑过一遍 [实测 2026-11-04]：`你好。世界` 只框 你/好/世/界 时，折族交出 `[0,2]zh / [2,3]null / [3,5]ja` 三族，投递确实是 `你好` / `。` / `世界` 三段，中间那段带着全局语种。

**接线时数出来的第二条（已实测，先不改）**：第二把刀的输入从整篇换成每一族之后，**族边界上那点空白会被切段器削掉**。`你好 世界` 框 你/好 为 `zh`、世/界 为 `ja` 时，那个没框的空格并进前一族（`langRuns.js` 的既定形状），`splitJapaneseText` 的首尾去空白再把它削掉 ⇒ 发出去的是 `你好` 与 `世界`，`segments[*].text` 依次拼起来**不再逐字符等于原文**（`Hello world こんにちは` 同样：`Hello world` / `こんにちは`）。这件事今天也在，只是范围从整篇的两端扩到了每一族的两端；影响面量过：界面读的是 `segment_bounds` 与 `duration`，没有一处按 `segments[*].text` 还原原文，而段间本就有 `silence_ms` 那段空隙 ⇒ 听感上不多丢什么。真要钉「发出去的文本逐字符等于原文」那条不变式，得连整篇那一支一起管，属第 13 条定稿框那一刀。

守卫：`synthesisService.nails.node.test.js` 本轮 **+10 条**（43 → 53，全部 [实测 2026-11-04 跑过]；验收时按 `git show 4e78b587` 与 HEAD 两版逐个 `test(` 数出来的是 10，不是接线那笔自检说的 11，全量 3484 = 3460 + `langRuns` 14 + 这里 10 才对得上）。两道合并门（真机 GSV 出声、浏览器界面走查）仍未过，本机无 GPU ⇒ 段数与 `silence_ms` 那一档听感测不了。

### Owner 2026-11-05 四条表态：第 3 刀的形状被其中两条改掉

问的是「第三刀有什么要我决策的」，回来的四条里有两条把我此前的写法作废了。逐条记原话与落点：

1. **定稿框改形：使用者编辑的是「格式」，不是整篇文本。** 原话：「这里建议用格式化来代替，意思是用户格式化，因为允许的输入只有一种情况，不可能同时输入 `<字|拼音>` 和 `[声母][韵母]` 同时输入的情况，所以用户选择和可以编辑的是格式，而不是整个文本框」。⇒ 我上一版为 3d 列的那三条候选（手改后按词重找 / 作废并点名 / 定稿框只读）**整档作废**，因为文本根本不被手改：定稿 = 原文 + 读音覆盖 + 那一份格式 的纯函数，`@N` 坐标从来不会漂。3d 那一刀交的东西随之改名：一个**单选**的格式选择器（任何时刻只有一种格式在场）加那一份定稿的显示，不是一个自由文本框。§7 第 13 条已按这句改写。
2. **样式来源：「前端照样式自行设置，这个和名片无关，名片是声明能力而不是格式的」。** ⇒ 与盘上的 `pron.inline_template` 冲突，量过的现状与两条候选写在 §5 那一行新的待表态里（一句提醒：线上那份的形状是那台引擎的 parser 决定的，不是我或前端可以随便挑的）。
3. **标点跟着左邻**（原话「哪来的句号」+「你想加入也行」）⇒ 已落 `06ef1a4c`，见 §5 那行「已定 · 已落地」。
4. **`SPEECH_LANG_ALIAS` 撤，纯透传** ⇒ 已落 `d451cd42`，见 §5 第 ① 条那句，连带闭合第 1 刀那第四个出口；同一刀落地时数出的那处既有 500 单列在 §5。

顺着第 3 条要订正一件我自己此前写错过的事（也是 Owner 那句话里的误解）：他说「`世界` 没有框选默认是中文，我记得我们的自动逻辑是打分制」。**打分制只活在界面那一份预览里，不落到线上**：`normalizeAssignments` 只把**显式框选**写进 `lang_overrides`（[web/src/lib/hanLanguage.js:60-72](../web/src/lib/hanLanguage.js)），`inferAutoHanLanguages` 与 `detected || previous` 只在 `HanFinalPreview` 显示归属（[web/src/components/pron/HanReview.jsx:340](../web/src/components/pron/HanReview.jsx)）。线上没有那个推断，未框的位置 `text_lang` 留语言栏那个值。**这一段当时诊断错位了，落地时读 HEAD 订正（2026-11-05）**：我写的「语言栏不是中文时，界面显示的汉字语种归属和实际发出去的不是一回事」不成立 —— `charLang` 给汉字那一条取的是 `inferredHan?.[index] \|\| direction?.base \|\| 'zh'`，钉成具体档时 `inferredHan` 是空对象，拿到的就是那一档的族（`all_ja`→ja），与线一致；Auto 时走的 `inferAutoHanLanguages` 又是引擎判据的逐条镜像，也与线一致。真正在「继承」的是**没有脚本信号的位置**（标点、数字、空白），那条 `detected || previous` 的起值写死成 `zh` ⇒ 正文以引号或空白起头时，第一个框固定画成中文，而线上那一段发的是语言栏那一个写法。这不是第 2 刀带来的新洞，是我在第 2 刀验收时报的那条不齐，只是我把位置说错了。**已定并落地（2026-11-05，Owner 给判据）**：见 §0 末八 ② 与 §5 那一行，改成开头那一段取语言栏那一档的族。**「不指定」那一档的显示落地时改了，订正这一句**（我上一版写「保持现有取值，本机问不到引擎的默认语种、不替它猜」）：那一档的族本来就是 `charLang` 给没框住的汉字取的那一个（音色族），标点与数字若另写一个 `zh` 字面，线上只发一段的文本在界面上会被画成两个不同族的框 ⇒ 现在三类位置走同一条取值；不动的是它**发什么**（仍一个键都不发）与框住的位置仍显示「不指定」。取值三档与对跑数字见 §0 末九。

### 「不指定」当时做不到：三个出口都把空当成一个值发出去了 [实测 2026-11-04 读码 · 同日第 1 刀已改，见这张表下面那段]

| 出口 | 当时的行为 | 要改的位置 |
|---|---|---|
| 前端候选表 | 空串被主动剔除，清空退回初值，注释原话写着「语种这一格没有「不设」这一项」 | [web/src/lib/engines.js:111-112](../web/src/lib/engines.js) 的 `mergeLangCandidates`、[GenerateTab.jsx:293-296](../web/src/components/generate/GenerateTab.jsx) 的 `commitTypedLang` ⇒ 「不指定」得是**一个显式候选**，不能用空串表达 |
| HTTP 请求体 | `text_lang` 在 **CORE** 组，CORE 只跳 `undefined`、空串照发；再上面一行 `cfg.text_lang \|\| cfg.language \|\| "ja"` 硬兜底，没设也变成一个具体语种 | [lib/engines/payload.js:54-60](../lib/engines/payload.js)、[lib/server/synthesis.js:78](../lib/server/synthesis.js) ⇒ 哨兵要能穿过那两处并且**把键整个删掉** |
| CLI argv | 值为 `None` 时**整个 flag 不出现** —— 这一条当时就有，缺的只是让上面那份哨兵送到 | [lib/engines/host.py:239-240](../lib/engines/host.py) |
| python 反射 | `kwargs = dict(call_params)`，`None` 会当成一个实参递给上游方法（`lang=None`）而不是省略该参数 | [lib/engines/host.py:617](../lib/engines/host.py) ⇒ 这一支要在这里剪 |

还有一处要分清：平台那份回落表首项是 `Auto`（[web/src/lib/langOptions.js:5](../web/src/lib/langOptions.js)），而 **Auto ≠ 不指定** —— Auto 是把那台引擎的「自动判定」那个值发过去，不指定是那个字段这次根本不发。两个候选同时摆在栏里，语义要在界面上说得开。

> **落地后（2026-11-04，第 1 刀：`66252bdf` → `72900319` → `47589bdc` → `cfa5f1b8`，加下方那笔台账）**
> 上面那张表的四条现在都过了，但过的方式不一样，得区分「跑过」与「读过」：
> - **前端候选表** —— 显式候选由 `withNoSetChoice` 接在 Auto 后面（不等名片抄），选中时在格子下面写清两档的差别；初值永不落在这一档。**浏览器界面走查这道门本机未过。**
> - **HTTP 请求体** —— 哨兵穿过那两条 `||` 回落，`payload.js` 四条写入路径（canonical 映射 / cfg 白名单透传 / 参数格子 / defaults 回填）共用一个判断，最后那条要记住被按住的键，否则「不发」会被回填成「发名片的默认语种」。负向断言钉的是**那个键不存在**，不是那个键为空。Node 侧跑绿。
> - **CLI argv 与 python 反射** —— 宿主的判断都判在各自的下游之前：argv 判在 style 分支之前（值 `None` 那条只盖到 `style="value"`，`boolean_optional` 拿到非空字符串会拼出 `--no-xxx`，那是发一个相反的意思）；反射那侧把哨兵从 kwargs 里滤掉，上游才会用它自己那个默认。**本机没有 python 解释器，这两条只经过阅读核对，没有跑过**，能自动核的只有一条文本对照（`languageField` 把三份 `NO_SET_LANG` 的字面值对表，从两份扩到三份）。真机那道门也仍未过。
>
> 还差一件：**这一刀给的是全局一个值，不是按段**。上面写的「中文那段带 `zh`、英文那段不指定」要等第二次切段那一条链路（§7 第 12 条）落地才能表达，届时的形状是每段一个 `text_lang`，值域就是「一个具体语种 / 这一档」。
>
> 另有**第四个出口当时不收这个记号**（读码 2026-11-04，第 1 刀验收时数出来的）：`/v1/audio/speech` 那条 OpenAI 兼容路径读的是请求体的 `language` 字段，走 `SPEECH_LANG_ALIAS` 那张归一表，表里没有的取值退回 `auto`。所以外部客户端发 `language: "NO_SET"` 得到的是 Auto，不是「不发」。它**不是静默的**：那条退回同时发一条 `X-Language-Warning` 头。界面那条路径没有这个问题 —— `/api/generate` 走 `generateService`，直接读请求体的 `text_lang`，不经过那张归一表。**要不要让 OpenAI 那条也认这个记号**当时属『出口那张表走名片驱动还是纯透传』那条待表态（§5、§7 第 5 条、§8 第 8 行），不是这一刀能自己定的。
> **上面那段已作废（2026-11-05 `d451cd42`）**：Owner 定「撤，纯透传」之后那张表整张删掉，`language` 原样成交下去的 `text_lang` ⇒ 外部客户端发 `language: "NO_SET"` 得到的就是「这一次根本不发语种那个键」，第四个出口闭合，`X-Language-Warning` 只剩「没人填」那一条路会发。那张表在文件里的引用位置（`:120-140` / `:489` / `:647`）随这一笔一起失效，不再标行号。

### 第二条：读音 = 现有面板 + 一个「发出去的那份」定稿框

「照搬现有前端」这句在码上成立：逐字/逐词给读法的面板、按语言分桶的覆盖、段内坐标与 `@N:词` 的位置核对都在（[web/src/components/pron/PronPanel.jsx](../web/src/components/pron/PronPanel.jsx)、[lib/util/positionOverrides.js](../lib/util/positionOverrides.js)、[lib/engines/pronDelivery.js:109-149](../lib/engines/pronDelivery.js)），投递出口也已经是**一处**（拼请求体之前，三条发送路径都过它）。

差的是 Owner 要的那一步：今天发出去那份串由平台生成完就直接发，用户看不到、也改不了。界面上唯一接近的是 `norm_text`（[PronPanel.jsx:278-283](../web/src/components/pron/PronPanel.jsx)），那是**引擎规范化后的文本**，不是投递标记之后的文本，两者不是一回事。

⚠ 这一形状顺带解掉 §3.6「三处口径」第 ② 条我上一版提的那个改法（把 `pron.notation` 扩成「一串 token + 各自成员于闭集 + 分隔方式」）：**不做了**。定稿框让切法由「样式预设 + 用户定稿」承担，平台不需要在名片里说清一台引擎怎么切音节 —— `notation` 退回它原本的职责（决定「读法」那一栏给哪种输入），投递语法进 `inline_template` 那一格与预设。名片侧要补的是**几份预设模板**，不是新格。

### 定稿框带来的结构后果（按「一体的定稿 → 再切段」这个形状，Owner 表态前我按这几条默认写）

1. **框里那份是整篇，不是每段一份**。Owner 定：不要让用户分段编辑，一体的才符合用户心智；分段只在发给引擎之前发生。⇒ **（2026-11-05 订正）一体的是「看」和「选格式」，不是「展开的位置」**：Owner 同一轮把这一句的后半推回去了（「音素只是展示的方式，本身不直接参与切分…每一部分再根据自己的切分规则进行切分」）⇒ 展开仍坐在段级的 `buildTtsPayload` 里逐段调（[synthesis.js:73](../lib/server/synthesis.js)，注释 `:72` 那句「切分与字数预算都在原文上」继续正确），我上一版据此写的「投递要从段级上移到整篇一次、切段与 `@N` 坐标改按定稿文本算、逐段发时不再重投」**整档作废**，同批作废的还有「标记 token 当原子」与「原文→定稿坐标平移」两处。我上一版写的「粒度跟着段走」也作废 —— 现在定的就是**显示按整篇、投递按段**，两侧各按各的形状。
2. **切段认标记为原子**：`splitJapaneseText` 最后那一刀按字数强切（[lib/server/text.js:4-5](../lib/server/text.js)），落进 `<字\|拼音>` 中间就把标记切破 ⇒ 两把刀（按语种、按长度）的预算都按 token 算。
3. **长度这一头反而对齐了**：切段在标记展开之后，`softLimit` 量的就是真正发出去那份 ⇒ 「原文 30 字、发出去 60 字」那种隐性超限消失。跟着要改的：[lib/engines/pronDelivery.js:19-22](../lib/engines/pronDelivery.js) 那段注释写的正是相反形状（「这一段先按原文切，再拼标记」＋变长是真实代价），实现这一刀时同一处一起改，留着会把下一个读的人带偏。
4. 覆盖匹配不上仍当场响（`PRON_SPAN_NOT_FOUND`，`pronDelivery.js:190-194`），不静默发原文；缓存不用管，指纹打在拼完的 payload 上（`synthesis.js:131-135`），定稿一改就自动不复用。

边界：`overrides`（带外那份键）这一档定稿框里显示的就是原文本身 —— 那份东西不进文本（`pronDelivery.js:175-178`）。这一档只有 GSV（§8 第 14 行），今天那条路一个字节都不许多改。

---

## 4. 数字 [实测 2026-11-03，web 那一行 2026-11-04 重测]

| 套件 | 数 | 红 | 红的归因 |
|---|---|---|---|
| lib 全量 | 1893 / 1828 过 / 61 跳过 | 4 | `pythonResolve` ×3（PATH 无裸 `python`，解析器也看不见引擎 venv）· `train` ×1（`Cannot find module 'js-yaml'`，根 `node_modules` 在本 worktree 与 `D:/Project` 那份里都是空的）—— ⛔ 都不是我改的文件 |
| web 全量 | **382 / 382 过**（2026-11-04 逃生口这一刀之后重测；上一份是 373，差的 9 条全是这一刀带的） | 0 | — |
| tools/engine-wizard | 1088 / 1077 过 / 1 跳过 | 10 | `uv was not found` / `spawnSync python ENOENT` —— 文件我一个都没改 |
| 守卫 | toneGuard(lib) 3/3 · commentDiscipline 3/3 · web toneGuard 2/2 · styleguard「引擎名」两条 2/2 | 0 | — |
| 根 runner 全量（`node tools/run_tests.cjs`）2026-11-04 §8 那一轮整理之后重跑 | **3436 / 3340 过 / 31 红 / 65 跳** | 31 | 名字逐条看过：`pythonResolve` / `firstWorkingPython` / 训练配置（`js-yaml` 缺）/ `--dry-run` 安装（`uv` 与 `spawnSync python` 都不在本机 PATH）⇒ 和环境绑定的那一批，与上一份同集合。这一轮只动了 [lib/engines/profile/languages.js](../lib/engines/profile/languages.js) 的两处注释，读那份文件的三个测试（`languageField` 27 + `pronField` 26 + `commentDiscipline` 3）单跑 **56 / 56 过** |
| 根 runner 全量（同一把命令）2026-11-04 第 2 刀后端接线之后重跑 | **3484 / 3388 过 / 31 红 / 65 跳** | 31 | 红的集合与上一行那批逐条同名（环境绑定的那一条根因链：看不见 venv、缺 `js-yaml`、缺 `uv` 与裸 `python`），**一条没多**。这一刀自己带进去的是 `synthesisService.nails` 那 10 条新守卫，单跑 **53 / 53 过**；`langRuns` 那 14 条与两份守卫（`toneGuard` 3、`commentDiscipline` 3）也在同一次跑里过 |

这一刀自己带进去的守卫：`pronDelivery.node.test.js` **22**、`pronField.node.test.js` **26**、
`languageField.node.test.js` **27**、`server/pronDeliveryWiring.node.test.js` **9**、
`routes/engines.node.test.js` **25**（含本轮新加的 null 那条）、`synthesisService.nails` 本轮 **+3**（400 两条 + 清单外仍 502 一条）；
前端 `pronDeliveryGate.node.test.js` **16**、`targetLangGate.node.test.js` **20**（原 11，逃生口 +9）。

我自己引入的红本轮全部清零：toneGuard 一处「其实」、commentDiscipline 8 处（`⚠`×2、双破折号×2、日期体与「实测」×4）、
styleguard 引擎名 7 处（`langProbe.js` 与它的测试注释里那三段逐台陈述改写成「三种形状」的通用判据，具体数据留在夹具 json 里）。

---

## 5. 未做 / 未验证 / 待 Owner 表态

| | 事 |
|---|---|
| ⛔ **未验证（合并门）** | 真机 GPT-SoVITS 出声；浏览器界面走查。走查被挡住的原因是**根依赖没装**（`express` / `js-yaml` 都不在盘上）⇒ 后端起不来。要做得先 `npm install`（会写进真实仓库的 `node_modules`），**等 Owner 点头** |
| ⛔ **未验证（第 1 刀新增）** | 本机**没有 python 解释器**（`python` / `python3` / `py` 都不在 PATH）⇒ 宿主 [lib/engines/host.py](../lib/engines/host.py) 那两条出口（argv 与反射）对「不指定」的处理**一行也没跑过**，只有阅读核对加一条跨端文本对照。这一档要在真机上确认的是：那张 CLI 名片的引擎，选「不指定」后命令行上真的没有那个 flag，而引擎用自己那个默认语种出了声 |
| ⛔ **未验证（第 2 刀新增）** | 按语种切段这件事到耳朵为止**一次没听过**：本机无 GPU、真机 GSV 那道门未过，所以「段数变多 + 每族一段拼接空隙」是不是比引擎自持混说难听，量不出来（Owner 自己把这一价写在 §3.8 那条口径里）。Node 侧能证的只有「段序列怎么折、每段带哪个语种、请求体里那个键在不在」，全部在 `synthesisService.nails` 那 10 条新守卫里 [实测 2026-11-04] |
| ✅ **已定 · 已落地（Owner 2026-11-05，`06ef1a4c`）** | 上表那条「没框的标点自成一族」。Owner 的原话是「哪来的句号」并同意「你想加入也行」⇒ 定的是**标点跟着左邻那一族**（开头没有左邻就跟右邻，和空白族现有一致），做法是把 `langRuns.js` 那个「整族都是空白才可并」的判据扩成「整族都是空白与标点」（数字与字母不许算进去，那些要发音）。这一档不改 `synthesisService.js` 那一侧，段序列仍然是一条扁平的序列，只是族数少一族（§3.8 那条表态段末）。落地后实测：`你好。世界` 框 zh + ja 折成两族、发两段 [实测 2026-11-05]。**顺带数出两条边界，都按现有口径处理、不再问**：① 音符记号（码点 2669 到 266C 那四个）算进可并那一类，因为按长度切段那层本来就把其中一个当句末标点使，而 `\p{P}` 判不到它；② 一族**整族**都是标点时（包括用户把标点也框住的那种），它同样被并进左邻，框在标点上的那个语种写法因此被丢掉且不报错 —— 界面产不出这一条（框选只落在汉字上），走的是 `lang_overrides` 那层既有的「旧条目当成没写过」的宽容，不是这一刀新加的静默 |
| 🟡 **待 Owner 一句处置（不是这条线要做的东西）** | `auto_zh_ja` / `auto_zh_ja_yue` 走到 `auto_base_lang` 那个门（[lib/routes/synthesis.js:342-347](../lib/routes/synthesis.js)）之后要读资产登记，而那是配方分支与整音色分支**各自块里**声明的局部量，门那一行在两个块之外 ⇒ 一次 `ReferenceError` 转 500，且 `rp.auto_base_lang` 有值时短路躲过、没值才炸。已核：`git log -S` 定在 `6ea8c465`（采用版本控制那一笔），旧基线 `a55031f8` 同样炸（新基线 `7e86299d` 上同样在，见 §0 末十 ③），撤表前后同一处 [实测 2026-11-05 读两版对过]。**Owner 2026-11-05 的反问是「什么 `auto_base_lang`，咱们什么时候要做这个东西了？」** ⇒ 答：这条线从没有一档要做它。`auto_base_lang` 是那台引擎 Auto 路由里「无假名的 CJK 段回落哪个语种」的既有参数，那条门和它读块外 `voiceReg` 那一行都是既有的；它进这条线的视野只是因为纯透传之后外部客户端能发 `language: "auto_zh_ja"` 撞到这个门。可达条件也要补一句给 Owner：`rp.auto_base_lang` 为空才炸，界面路径基本不撞（`GenerateTab.jsx:521` 会填上），要撞得走 `/v1/audio/speech` 那条。所以这一条从待表态降成一句处置：① 单开一笔小修（把那个局部量提到两个分支之外，一行级）② 划到那条路由自己的账上，本线不动。我这刀的测试（`synthesis.enginePayload` 那条 `/voiceReg is not defined/`）先留着，它是既有事实的登记，不是这条线的回归。纯透传那一刀只把「撤表前后撞的是同一个门」钉成可跑的，没有动那个门 |
| 🔴 **待 Owner 再定一句（第 3 刀形状定了之后数出来的）** | 「样式和名片无关，名片是声明能力而不是格式的」这句与盘上的 `pron.inline_template` **正面冲突**：它是名片的一个键（[lib/engines/profile/pron.js:27](../lib/engines/profile/pron.js) 的 `PRON_KEYS` 里有它），`:89-96` 还写着硬要求「`pron.modes` 里有 inline 就必须写 `inline_template`」，渲染时 [lib/engines/pronDelivery.js:188](../lib/engines/pronDelivery.js) 拿的就是它。盘上现状量过：**已装的四张名片里只有 gpt-sovits 写了 `pron` 段，且是 `modes:["overrides"]` 加 `notation`，没有任何一张写 `inline_template`** ⇒ 撤它的代价只在契约、schema 与那两条硬要求上，不动任何现有引擎。⛔ 但有一句我必须先报再动：「发出去的那一份长什么样」不是纯界面事，那台引擎的 parser 只认它那一种记法（CosyVoice 3 收 `[j][ǐ]`、IndexTTS 2.5 收 `<字\|读音>`，都是第一手核过的），**界面自选格式可能拼出那台读不懂的文本**。两条路：① 名片只声明 `modes`，模板从界面那一份样式来（则 `pron.js` 那条硬要求作废，`cfg` 要新增一个格式来源）② 名片那格保留，但它的身份从「格式」改成「这台线上必须长成的形状」，界面那几份样式只管书写与显示。我按哪条做取决于你这一句 |
| 🟡 **刻意未做** | 留痕：`applied` / `missed` / 发送档进 `meta.json`（§2.1 那一笔的归宿） |
| 🟡 **刻意未传** | `TextPrepModal` 在 Compare / Transcript 那三个渲染点没传新 prop ⇒ 那三处继续走带外 |
| 🟡 **不进配方** | `pron_mode` 不写进 recipe，只作浏览器偏好（与 `force_resynth` 同类） |
| ✅ **已定（Owner 2026-11-04「以今天的决策为准」）** | 命名漂移收口：顶层键就是 `language` / `pron`（单数），代码为准。2026-11-02 发到 issue #26 的那份契约说明里写的 `languages` / `voice_defaults` 作废，PR #32 的 `languages` 表整条形状作废 —— 要同步的清单见 §8 |
| ✅ **已定（Owner 2026-11-04 第二条口径）** | 「那一列填了就把前端的能力开放」= 平台不加「这条入口认不认这个 flag」的门控（§3.7 末）。平台欠的是报错文案，见 §7 第 10 条 |
| ✅ **已定（Owner 2026-11-04 亲自给出做法，「记好」+ 同日给出顺序）** | 两条做法：混说 = 框选语种后**按三步走**（第一次切段按语种 → 第二次切段按长度防太长 → 音素级在切完之后），逐段发给引擎、后端拼起来，不依赖引擎自持混说；并给语言栏加 **No Set /「不指定」**（那个字段整个不发）。音素级 = 照搬现有面板后再进**一个定稿框**，框里就是马上发给引擎的那份文本（粒度按段），样式可预设。全文与逐条落点在 **§3.8**，切法见 §7 第 11 / 12 / 13 条。口径当轮只记、代码一行没动 · **同日更新（第 1 刀落地后）**：那一半（「不指定」）已落三笔本地提交，落的是**全局值**；混说三步与一体的定稿框这两半仍未动代码 · **再更新（第 2 刀后端接线落地）**：混说三步的**后端那一半已落**（折族进切段、每段一个 `text_lang`、「不指定」按段带），欠的是前端那一刀与第 13 条的定稿框（§3.8 接线那段、§7 第 12 条）· **再更新（2026-11-05 第 2 刀前端落地）**：前端那一刀也落了（`b77aec1d` + 我验收补的 `ce233b1e`）⇒ 框选那一栏的候选现在是名片声明的取值范围加「不指定」，写法原样投递、族名只留给界面。三步里只剩第 13 条那一个一体的定稿框没动代码（§0 末七那行）· **再更新（2026-11-05 Owner 定「音素本身不直接参与切分」，§0 末八 ①）**：那一步的形状从此没有歧义了，切分的输入始终是原文（折族按框选的语种边界、再按各自那档的切段规则切长度），音素展开只决定「那一段最终发出去的文本长什么样」，这正是今天已落地的形状 ⇒ 我为「定稿是一体的」推出来的 3a / 3b / 3c 三档整档作废，第 3 刀只剩 3d 那一格（单选的格式选择器 + 那份定稿的显示），它仍撞 §5 那条 `inline_template` 待再定的一句 |
| ✅ **已定 · 已落地（Owner 2026-11-05 给判据，代码 `d953762a`，全文见 §0 末八 ② 与末九）** | **界面最终预览里那一段没有脚本信号的位置按语言栏那一档显示，开头不再一律画中文**。Owner 的原话是「默认所有汉字都是中文，粤语用打分制，日语用污染制度，污染整个标点符号前后围住的端，主要是逗号句号书名号双引号，单引号还有日语的那个引号，这些都是老逻辑了」。对着引擎侧逐条核过：clause 那个「端」是句末标点加逗号族（`_SENT_END`）与九对成对引号（`_QUOTE_PAIRS`，含「」『』“”‘’（）()〈〉《》【】，日语那两对也在内），clause 内有假名判 ja，否则粤语加权分 `strong*2 + weak − han*0.05 > 1.5` 判 yue，都不撞就落 base（[engines/gpt-sovits/infer/TTS_infer_pack/TextPreprocessor.py](../engines/gpt-sovits/infer/TTS_infer_pack/TextPreprocessor.py) `:50` `:36-49` `:67-78` `:96-120` `:200-229` `:267-305`）[实测 2026-11-05 读码]。这套在前端早有一份逐条镜像（[web/src/lib/autoLanguage.js](../web/src/lib/autoLanguage.js) 文件头写明它是那份 python 的 mirror）⇒ **语言栏停在 Auto 时预览与线上本来就同源**，那一条不齐不在 Auto 这一支。**我上一版对不齐位置的判断是错的，读 HEAD 订正**：上一版写「没框的汉字继承前一个语种，语言栏钉 `all_ja` 而正文纯汉字时预览画中文」⇒ 那一支不成立，`charLang` 对汉字取的是 `inferredHan?.[index] \|\| direction?.base \|\| 'zh'`，钉成具体档时 `inferredHan` 是空对象，拿到的本来就是那一档的族（`hanOverrideDirection` 已算好 `all_ja`→ja）。真正在继承的是**没有脚本信号的位置**（标点、数字、空白）：`detected \|\| previous` 那个起值写死成 `zh` ⇒ **开头那一段**不管语言栏钉成哪一档都画中文，而线上那一段发的是语言栏那一个写法。改成「开头那一段取语言栏那一档对应的族」，Auto 那一支取音色族，其余没有信号的位置继续跟左邻那一段（与本节上面那条「标点跟左邻」同一判据）。**这一档只改显示判据，线上发什么都不动**：`lang_overrides` 仍只装显式框选，未框的位置照发语言栏那一个写法。**「不指定」那一档这轮不动显示**（我上一版写的这一句，落地时改了，见下面那句订正），理由是线上「那个键整个不发」时读的是引擎自己那个默认语种，本机没有 python 解释器、跑不了真引擎，那个默认是什么不能猜（登记在 §7 第 12 条末）。**订正一句：「不指定」那一档的显示这轮也动了**，理由换成「同一档里三类位置（汉字、数字、标点）取同一个族，否则线上只发一段的文本在界面上被画成两个不同族的框」；不动的是它发什么（仍一个键都不发）与框住的位置仍显示「不指定」。落地的取值与数字见 §0 末九 |
| 🟡 **残留（#96 落地时数出来的两条，都不必表态，登记给后面那一刀）** | ① **紧跟在框选汉字之后那一个标点，预览并进左邻那一段、线上把它留在后一段**：后端按整族判「可并」（`SILENT_RUN_RE` 对整族判一次），界面按单个位置判，要逐位对齐就得把 `buildLangRuns` 抄进界面，我没做。实测对跑 320 组里不齐 24 组、逐字符摊开差 24 个位置，**其中要发音的字符 0 个**，所以两侧对同一个字的语种结论没有分歧，差的只是那一个标点落在哪个框里；这一条改前同样，不是本刀带进来的。第 3 刀那个定稿框显示的是真正按段的文本，边界最终以那里为准。② **语言栏取的是没有汉字族的写法时（名片实测的 `en` 就是）`hanOverrideDirection` 返回 null** ⇒ 框选那一栏整栏不画（`forcedPositions` 被 `hanDirection ?` 短路），而 `TextPrepModal` 仍无条件渲染 `HanFinalPreview`，那份预览把汉字画成中文，线上那一段发的却是 `en`。这是既有形状，与 §5 上面那条已落地的预览行同一类，动它要先定「那一档到底该不该给汉字一个族」，不属这一刀的判据范围 [实测 2026-11-05 读 TextPrepModal.jsx:39-82 与 hanLanguage.js:157-180] |
| 🔴 **待 Owner 表态** | `pythonResolve` 看不见引擎 venv 要不要单开一刀（本机 13 条红的公共根因） |
| 🔴 **待 Owner 表态** | 本份要不要进 [`docs/README.md`](./README.md) 的索引 —— 那是第三处共享文件，为了隔离我暂时没动它 |
| 🔴 **待 Owner 表态（这一轮整理新数出来的）** | ① ✅ **已定（Owner 2026-11-05「撤，纯透传」）**：那张 `SPEECH_LANG_ALIAS` 整张删，调用方发来的 `language` 原样成交下去的 `text_lang`（连大小写都不动），不再有「表里没有就退回 auto」和那条由不认识引起的 `langWarning`；`language` 缺失时那条 language-less 警告与「请求 > 配方 > 资产 > auto」那条链**原样留着**（那是「没人填」那一档，与换算无关）。撤它同时闭合第 1 刀那条「第四个出口不收这个记号」：`NO_SET` 今天走到这里被换成 `auto`，撤表后它能原样走到 `payload.js` 把那个键删掉。连带一条纯透传的直接结果：`auto_zh_ja` 不再被翻成 `auto_zh_ja_yue`。我上一版据此写「那个 `auto_base_lang` 门从此命中不到」——**这句是我推出来的，实测作废**：门里第二支列的就是 `auto_zh_ja` 这个写法，撤表前后都命中，改的只是撞门时带的那个值；命中之后那一行读的是两个分支各自块里声明的资产登记，在这个出口上取不到 ⇒ 一次 500，见下面那行新的待表态。② PR #32 作废之后那六条子孙怎么重堆：#33 与 #40 的正文要按今天的形状重写，#34 / #35 / #37 / #38 只需换 base（自身 diff 里对旧名字零引用 [实测 2026-11-04]）；③ 更正能不能发到 `issue #26`（评论 `6580565015` 那份契约说明 + 正文 §7.1 / §7.2 那两处旧形状），以及 `docs/ENGINE_ONBOARDING_CONTRACT.md` 要不要补 `language` / `pron` 两节（§8 第 10 行）—— ② ③ 是共享动作，「先不push」没撤销前我一条都不做。（原列的第 ④ 条「indextts2.5 接法三选一」已撤：Owner 定的是「名片多语言那一列填了 `--lang` / `--language` 就开栏」，见 §3.7 末，那不是待表态。） |
| 🔴 **待 Owner 点一句（向导「可选能力」那一区里远端那三格的形状缺陷，本刀没动）** | [tools/engine-wizard/editor/OptionalCapabilities.jsx:25-32](../tools/engine-wizard/editor/OptionalCapabilities.jsx#L25) 那个 `declareArg` 无条件写 `params.call_time`，也不分 `call.kind` 就写 `call.args` ⇒ ① 名片用新版 `parameters[]` 时（向导新 scaffold 出来的引擎都是这一型）在区里填**运行设备 / 音频输入 / 输出格式**任一格，交出的名片被 [lib/engines/parameterDeclaration.js:47-49](../lib/engines/parameterDeclaration.js#L47) 判无效（「参数只能声明一次」）；② `call.kind` 是 `python` 时那份 `call.args` 不是合法键。两处都 [实测 2026-11-05]，跑的是真组件与真 DOM，数字在 §0 末十一。我这一刀只把自己那一格改成按名片形状分岔（语种格另有一条指路文案），那三格是远端 A59 / A62 的代码，动不动、跟着哪一刀动归 Owner 点一句：它们与 `language` / `pron` 两格共用一个 `declareArg`，所以「按名片形状分岔」这件事要么一次改五格，要么留一份不对称。 |

---

## 6. 边界（已定，不再重开）

- ⛔ **云 TTS API 不进契约**（Owner：「这个麻烦留给社区吧」「谷歌云一个契约，微软云一个契约……不是永远无法收敛？」）
- ⛔ 不为单一台引擎改抽象层（Azure 那种形状特殊的不为它动契约）
- ⛔ `markup` / `dictionary` 两格已撤销，不再提
- ⛔ 不在 `language` 格新造第三种相位词
- 判据仍是那一条：**这一格能不能变成容器里的一行？** 能才进契约

---

## 7. 下一刀

1. 留痕那一笔（§5）：`deliverText` 已经把 `applied` / `missed` / `sent` 交出来了，缺的是把它们写进 `meta.json` 并在界面上看得见。
2. 向导侧把 §3 的探测结果接进那一次点击（`needs_human` 的落点要有人确认的入口，不是报告里一行字）。
3. 安装期那道按 `kind` 的交叉校验还缺半边（§3.1）：`language.param` 必须等于 `maps.text_lang` 这一条**已经查了**（[lib/engines/profile/languages.js:64-72](../lib/engines/profile/languages.js)，不一致当场 `ENGINE_MANIFEST_INVALID_VALUE`）；缺的是「这个键真发得出去」那一半 —— cli ⇒ 目标键要同时出现在 `params.call_time` 与 `call.args`；python ⇒ 只要 `call_time`；http ⇒ `maps` 那一行就够。今天这一半没人查，症状是「界面填了、引擎没收到」。
4. `TARGET_LANG_OPTIONS` 解绑（§3.5 末）：那份表今天在 8 个组件文件里被引用 13 处（`grep -c` [实测 2026-11-04]），退出它要连自动语种判定与初值一起动（§8 第 7 行）。
5. ✅ **已定并已落（Owner 2026-11-05「撤，纯透传」⇒ `d451cd42`）**：出口那张 `SPEECH_LANG_ALIAS` 归一表（§8 第 8 行）整张删掉，调用方写什么就往下发什么，「平台还在替引擎猜写法」那一处从此没有。同一笔闭合第 1 刀欠的第四个出口（`NO_SET` 现在能原样走到 `payload.js` 把那个键删掉），并顺带改了界面 API 指南卡那两处旧契约文案；`docs/CHANGELOG.md` 里 v1.0.4 那句历史记录不改写。
6. 对外契约文档补一节（§8 第 10 行）：`language` / `pron` 两段今天在那本契约里根本不存在，§4 的「23 个键」实测是 29 个、锚点也已搬走。
7. 向导认识这两格（§8 第 11 行）：`fieldmeta.js` 的 SECTIONS 里没有 `language` 也没有 `pron`，注释还写着「17 个」而实测 19 个 ⇒ 名片作者用向导写不出这两格。
8. 模板给一段真填好的实例（§8 第 12 行）：`_TEMPLATE/manifest.json` 的 `maps` 没有 `text_lang`，照抄的人补 `language.param` 一定撞那道交叉校验。
9. Owner 撤销「先不push」后：把这条线拆成可独立回滚的几刀提交（契约 schema / 出口与 400 / 前端门控 / 逃生口 / 向导探测），再建 PR。
10. 名片填了那一格、平台不校验它发得出（§7 第 3 条那半边缺的正是这一条）：indextts2.5 那份名片今天语种那格是空的（`cli_v2 synth` 那条入口确实没有语种参数，§3.7），但谁把它填成 `--lang` 而入口仍不换，平台会照发、那台当场 argparse 报错 —— 按 Owner 口径这是名片作者的责任，平台不加门控，所以**报错文案要能指出「名片填的那个 flag 这条入口不认」**，否则用户看到的是引擎的 stderr。这条属于我这一刀。
11. ✅ **不指定 / No Set —— 已落（2026-11-04 第 1 刀，`66252bdf` + `72900319` + `47589bdc` + `cfa5f1b8` + 本笔文档）**：一个显式候选 + 一个穿过三个出口的哨兵，语义是「这个键这次不发」而不是「发一个空值」。名片零改动、GSV 行为零改动（它那一格继续照发）。**但这一刀给的是全局值**：12 里那句「英文那段不指定」要等每段一个 `text_lang` 才表达得出来，届时那一档只是段取值域里的一个成员。落地与未过门详见 §3.8 那张表下面那段。
12. **多语言混说 = 切段合成三步**（§3.8 第一条，Owner 定）：按语种第一次切段 → 每个语种段按长度第二次切段 → 逐段各带一个 `text_lang` 发、后端拼。✅ **后端那一半已落（2026-11-04 第 2 刀，见 §3.8「第 2 刀后端接线落地」）**：折族接进 `splitJapaneseText` 之前、段序列汇平、每段一个 `text_lang`（含「不指定」按段带）、族数大于一时整段那一支让路；`langRuns.js` 一行没改。我上一版写的「第三步零改动」作废 —— 定稿是一体的，投递就得从段级上移到整篇一次。没框语种 ⇒ 走今天整段那一支，不抢引擎自己的混说（整篇框成同一个写法也算「没框到第二个语种」，那一族不覆盖 `text_lang`）。这一条剩下的三处：① **前端那一刀的语种取值**要从名片声明的取值范围里选（`languageChoices`），而不是把平台词 `zh` / `ja` / `yue` 硬塞成引擎可能不认的取值（§3.8 那条 Owner 口径的第二半）✅ **已落地（2026-11-05 `b77aec1d` 加我验收补的 `ce233b1e`，见 §0 末七那行）**；② **两把刀把标记 token 当原子**，跟着第 13 条一起做 —— **作废（2026-11-05 Owner 定「音素本身不直接参与切分」）**：切两把刀时标记还不存在（展开在段级的 `buildTtsPayload` 里，切完之后），没有可被劈开的 token，见 §0 末八 ①；③ **标点自成一族**那一条 Owner 已定（2026-11-05「哪来的句号」+「你想加入也行」）⇒ `langRuns.js` 那个「整族都是空白才可并」的判据扩成「整族都是空白与标点」，标点跟着左邻那一族，段序列形状不变只少一族（数字与字母不许算进去，那些要发音）；「过短的段要不要并」仍没有判据（那要名片给一个依据），不动。界面上的 `HanFinalPreview` 是一份显示，不是这条链路的输入 ⇒ 它那份「没框的字继承前一个语种」（`detected || previous`）与线上「未框的位置留语言栏那个值」不是一回事。**我上一版写着「这条与 ① 同一刀收口」，订正：① 落了（2026-11-05），这一条没跟着落**，因为动哪一侧是 Owner 的事：要么改预览让它按语言栏那个值说话，要么给线上补一套自动判定（后者要碰「平台不换算」那条口径）。登记在 §5 那条待表态。**已定（2026-11-05 Owner 给判据，§0 末八 ②）**：「默认所有汉字都是中文，粤语用打分制，日语用污染制度…这些都是老逻辑了」。按这句，Auto 那一支预览与线上本来就同源（前端 `web/src/lib/autoLanguage.js` 是引擎 `TextPreprocessor.py` 的逐条镜像，clause 边界、假名污染、粤语加权分阈值 1.5、base 回落都对得上 [实测 2026-11-05 读码核过]）；不齐的位置我上一版说错了，读 HEAD 订正：不是「没框的汉字继承前一个语种」（汉字在钉成具体档时取的就是 `direction.base`，与线一致），是**没有脚本信号的位置**（标点、数字、空白）那一条 `detected \|\| previous` 的起值写死成 `zh`，于是开头那一段不管语言栏钉成哪一档都画中文。改成取那一档对应的族（`hanOverrideDirection` 已算好 `all_ja`→ja 这类）。✅ **已落地（2026-11-05 `d953762a`）**：取值改成三档补（位置自己有说法 / 钉成具体档而要发音的位置取语言栏那一档 / 其余跟左邻、开头跟右邻、整篇没说法才落那一档），「可并走」的字符集与后端那条 `SILENT_RUN_RE` 同源并加了一条跨文件守卫逐字符比那两份成员集；对跑与边界核对的数、以及残留那一条（紧跟框选汉字之后的标点并进左邻，而线上留在后一段）全在 §0 末九。
13. **定稿框**（§3.8 第二条）：**一体的整篇**这条成立（Owner：不要让用户分段编辑），但 2026-11-05 改了形：使用者**编辑的不是文本，是格式**，任何时刻只有一种记法在场（原话：「用户选择和可以编辑的是格式，而不是整个文本框」）。⇒ 我上一版为这一刀列的「手改定稿之后 `@N` 坐标怎么办」三条候选（按词重找 / 作废点名 / 只读）**整档作废**：文本不被手改，定稿是 原文 + 读音覆盖 + 那一份格式 的纯函数，坐标没有可漂的来源。跟着要动的还是那三处，切法按依赖重排成四笔，各自可独立回滚：**（2026-11-05 Owner 定「音素本身不直接参与切分」⇒ 下面 3a / 3b / 3c 三档整档作废，理由见 §0 末八那条 ①：切分的输入始终是原文，今天代码已经是这个形状，只有 3d 还欠。这一段留着是为了记下我推错的那一步——我把「定稿是一体的」读成了「展开要发生在切分之前」。）****3a** 投递点从段级上移到整篇一次且不重投，实测落点面是**三个**调用点不是一个（`generateOneSegment`，分段与整段两支都经它 [lib/server/synthesis.js:129](../lib/server/synthesis.js)；`/v1/audio/speech` 流式 [lib/routes/synthesis.js:422](../lib/routes/synthesis.js)；非流式 `:566`），`buildTtsPayload` 的新入参不许带默认值，漏投要当场响，安静发原文就是「改了读音而声音没变」那一类；**3b** 两把切段刀把标记 token 当原子（`splitJapaneseText` 最后按字数那一刀会切破 `<字\|拼音>` 那类），3a 一落这条从「该做」变「必须做」，所以 3a 与 3b 同一批做完，别留「后端已按定稿切段、界面上还没有那个框」的中间态过夜；**3c** 折族与切段的输入从原文换成定稿，要一张「原文 @N → 定稿 @N」的平移表（展开是一串不重叠替换，按插入长度累加即可），而 `overrides` 那一档文本没变、带外那份覆盖仍要逐段换算，缓存指纹不用管（它本来就打在拼完的 payload 上）；**3d** 界面那一刀交的是「一个单选的格式选择器 + 那一份定稿的显示」，样式预设由前端自带（Owner：「这个和名片无关，名片是声明能力而不是格式的」⇒ 与 `pron.inline_template` 撞，见 §5 那条待再定的一句）。长度反而不用管了（切段在展开之后，每段自然不超 `softLimit`）。顺带订正 [lib/engines/pronDelivery.js](../lib/engines/pronDelivery.js) 头部那句「进来的 text 是 broker 分好段的那一段」与 [lib/server/synthesis.js](../lib/server/synthesis.js) 里「三条发送路径都经过这里」那两处注释，3a 之后它们是错的 —— **作废（2026-11-05）**：3a 不做了，那两处注释继续正确，而且 pronDelivery.js 末尾那句「这一段先按原文切，再拼标记，所以模板让文本变长也不会改变切分」正好就是 Owner 这句「音素本身不直接参与切分」的代码版，不动、也不加「谁定的」那种引用。这一刀动的是「谁最后决定发出去的文本」，比前两刀大，放最后。

---

## 8. 决策对照：今天之前记下的、现在不成立的那几条

Owner 2026-11-04 定的口径是「以今天的决策为准」，并说 PR #32 那一格「解决了」。这一节把**被作废的说法**逐条留在纸上：
外面（PR 正文、issue、契约文档）还写着旧形状的地方要按这张表改，改不动的就在原处标「已被 §8 第 N 行作废」。

| # | 旧说法（在哪里还写着） | 为什么不成立 | 现行的说法 |
|---|---|---|---|
| 1 | 顶层键 `languages`：一张「平台语种码 → 这台引擎的写法」的表，逐位置（`text_lang` / `reference_lang`）映射，平台把码换成引擎写法（PR #32 标题与正文、2026-11-02 发到 issue #26 的契约说明，配套名 `lib/langCodes.js` / `language_map` / `mapLanguage` / `legacyLangToEngine`） | 今天树里这些名字**都不在**：`lib/langCodes.js` 没有，`language_map` / `mapLanguage` / `legacyLangToEngine` 全仓零命中（`grep -rn` [实测 2026-11-04]）；这一刀要解决的从来不是「同一个码在不同引擎里写法不同」，而是「这台引擎到底有没有语种落点、叫什么」 | 顶层键是 `language`（单数），只有 `param` / `choices` / `default` 三段（[languages.js:29](../lib/engines/profile/languages.js)）；`param` 必须等于 `maps.text_lang`，否则名片装不上；界面的值逐字发出去，平台不在语种之间做换算。**唯一还在做换算的是透传出口，见第 8 行** |
| 2 | 「语言栏是一个下拉，候选只能来自名片声明的取值范围；拿不到取值范围就不画那一栏」 | 21 台 CLI 里只有 2 台的 flag 带闭集（§3.4），按这句话 19 台要撤栏；Owner 要的是不改变布局的自定义入口（§3.5） | 一个控件：候选（名片声明的取值范围，没声明时用平台那份回落表）+ 这台引擎上打过的 + **自由打字**。平台不校验、不翻译，打了非声明的取值就在行下说一句 |
| 3 | 「契约键不装引擎的值表」（我自己 §1.1 上一版的原话） | GSV 名片今天就装了一份 6 值表；而且这条判据的强度取决于 `choices` / `default` 归不归名片，那一格还没表态 | 收窄成「名片写了就用，没写平台不编，那一格照开」。**`choices` / `default` 要不要留在名片仍是未决**（§3.1），但逃生口之后它不再是拦路的那一格 |
| 4 | 三种投递方式是通用能力（`overrides` 也算一条通用路） | Owner 当天上午认可逐字/音素级就是 GSV 专属：它靠的是本项目给那台推理运行时打的补丁；21 台 CLI 里 0 台有**带外**读音入口（§3.3 / §3.4） | ⚠️ **这一行本身被第 14 行改掉一半**：`overrides` 只有 GSV 那半仍然成立，「逐字读音只有 GSV」那半不成立。当天傍晚核出 CosyVoice3 与 IndexTTS2.5 都有文本内联的逐字校准（§3.6） |
| 5 | `voice_defaults` 是要进契约的顶层键（issue #26 契约说明里与 `languages` 并列提到的那一个） | 今天的 `TOP_KEYS` 里没有它（[topkeys.js:16-26](../lib/engines/profile/topkeys.js)）；PR #31 也已按 Owner 答复挂起 | 不在契约里。音色默认值属于「画布暂缓 + `voice_defaults` 不收」那条答复的范围，谁要提先回 issue #26 |
| 6 | PR #32 正文里那条「例外 1：没写 `languages` 的引擎收到的语种值变了 ⚠️ 待 owner 确认」 | 它问的是「平台改了发给非 GSV 引擎的语种值对不对」，而今天的形状根本不做那次换算 ⇒ 问题不成立 | 撤掉这一条待确认。今天等价的风险换成了另一件事：用户自己打进去的串平台不校验，界面上那句说明就是它的处置 |
| 7 | 「平台那份六个值的表是通用回落」：`TARGET_LANG_OPTIONS` 与 `cfg.language` 空则落 `ja` 那一档（[lib/server/synthesis.js:78](../lib/server/synthesis.js)、[lib/server/assetScan.js:19-21](../lib/server/assetScan.js)） | 那六个写法是一台引擎的 mode 串，`ja` 是它的裸码 —— 都不是平台的词。逃生口之后这条更明显：名片没声明值域的引擎，语言栏一开就带着一个从这份回落表推出来的值，而它多半不认 | 未决。今天只做到「看得见」（`undeclared` 那句说明），没做到「默认就对」。初值改取音色码而不是 mode 串，归 `TARGET_LANG_OPTIONS` 解绑那一刀（§7 第 4 条） |
| 8 | 「OpenAI 兼容出口那个 `language` 字段用的是平台的词」：`SPEECH_LANG_ALIAS`（[lib/routes/synthesis.js:120-129](../lib/routes/synthesis.js)）把 `zh` / `ja` / `ko` 归一成 `all_zh` / `all_ja` / `all_ko`，认不出的一律落 `text_lang = "auto"`，只在响应头 `X-Language-Warning` 里说一句（`:211-214`、`:278-281`），告警文案还把 `all_zh/all_yue/all_ja/all_ko/auto_zh_ja_yue` 写成「canonical」 | 那七个写法是一台引擎的 mode 串，却被放进了平台出口：外部客户端对着一台把语种写成 `zh` / `ZH` / `zho` 的引擎发 `language: "zh"`，收到的是 `all_zh`。这张表也不在任何测试的覆盖里（`grep -rln SPEECH_LANG_ALIAS lib --include=*.test.js` 零命中 [实测 2026-11-04]）。它和第 1 行那条作废的抽象是同一句话的两种写法：平台替引擎猜写法 | 未决（**已定并已落 2026-11-05：选 ②，`d451cd42`** —— 那张表整张删，出口不做归一，`language` 纯透传，连「不认识就退回 auto」与那条 `langWarning` 一起没了；这一行记的是它作废前的形状） |
| 9 | 「`language` 那一段没写 ⇒ 语言栏不开，请求体里也不带语种的键」——我自己那份代码注释的原话（[lib/engines/profile/languages.js:32-34](../lib/engines/profile/languages.js)） | 直接喂 `assembleEnginePayload` 量过一次 [实测 2026-11-04]：名片只有 `maps.text_lang` 的映射、没有 `language` 段，请求体照样带出 `{"lang":"auto"}`。发不发那个键由 `maps` 决定（[lib/engines/payload.js:54](../lib/engines/payload.js) 的 CORE 那一圈），`language` 段只门控界面那一格 | 注释已改对（这一段只管界面，管不到请求体）。顺带出一条真问题：一台没声明语种落点的引擎仍然收到 `text_lang`，值是合成链路上的回落（`"auto"` 或音色自带），不是用户选的 |
| 10 | 对外契约文档 §4：「顶层键白名单 `lib/engines/profile.js:294`，**23 个键**，多一个当场抛」 | 今天的名单是 **29 个**（数 [lib/engines/profile/topkeys.js:16-26](../lib/engines/profile/topkeys.js) 的字面量 [实测 2026-11-04]），锚点 `profile.js:294` 现在是另一段函数；全文对 `language` / `pron` 两段**零命中** [实测 2026-11-04] | 这一条才是「抽象层不成立」最大的一块：今天对外那本契约里根本没有这两格。要补的是 `language.param === maps.text_lang` 那条落点约束、取值范围可缺省、三种投递方式，以及 §9「界面按名片长」那句已经太窄的描述 |
| 11 | 「向导认识这两格」：PR #32 / PR #33 正文都写着清理清单与 `core/fieldmeta.js` 里有标签和警告 | [tools/engine-wizard/core/fieldmeta.js:19](../tools/engine-wizard/core/fieldmeta.js) 的注释说「顶层段：17 个」，`SECTIONS.length` 量出来是 **19**，而且 `language` / `pron` 两个 key 都**不在** SECTIONS 里 [实测 2026-11-04] | 名片作者用向导写不出这两格：没有标签、没有 howto、没有危险提示。PR #32/#33 正文里那句「向导认识」按今天的树不成立，重开这两条 PR 前要一起改 |
| 12 | 「模板里有真填好的实例可抄」（issue #26 正文里对 `engines/_TEMPLATE/manifest.json` 的那句） | 模板的 `maps` 只有 `{ text, reference_audio }`，**没有 `text_lang`**，`language` / `pron` 两段也没有实例块（读 JSON 核过 [实测 2026-11-04]）；而 `language.param` 必须等于 `maps.text_lang` | 抄模板的人要走一步文档里没写的事：先往 `maps` 补 `text_lang`。不是静默坑——撞上的时候那道校验的报错文案会指名要补哪个键（[languages.js:64-72](../lib/engines/profile/languages.js)）。要么给模板加一段真填好的 `language` 实例，要么在文档里写明这两步的顺序 |
| 13 | 「能力由名片声明，界面按声明置灰；没声明的引擎不再收到必然 501 的请求」（PR #33 整篇的立论） | 今天树里 [lib/routes/pron.js:50-53](../lib/routes/pron.js) 明写「②『这台能不能预览』是**问出来的，不是名片声明的**……不加 `supports_pron_preview` 这类字段，道理同端口：由平台算出来，不由名片声明」；`PRON_KEYS` 也没有 `preview` 这一格，写了当场 `ENGINE_MANIFEST_INVALID_VALUE`（[pron.js:27](../lib/engines/profile/pron.js)）；读音投递那三种错的处置是 **400**，不是 501/502（[lib/services/synthesisService.js:15-18](../lib/services/synthesisService.js)） | 两件事今天各自成立，别混：`pron.modes` 声明管的是**校对面板那一栏开不开**（投递方式），预览「这台答不答」仍然是问出来的。PR #33 把后者也改成声明驱动，和那三条里的一条正面冲突 ⇒ 它要么收窄成只管前者，要么先作废那段注释；这条不由我定 |
| 14 | 「逐字 / 音素级校准归 GSV 专属，21 台 CLI 里 0 台有读音入口」（§3.5 上一版原话，也是第 4 行「现行」那一列当天上午的说法） | 分母错了两处：① **按引擎折叠了模型版本** —— 逐字校准只在新版本上有（CosyVoice 3、IndexTTS 2.5），夹具记的是 cosyvoice2 / indextts2；② **「0 台」用的判据是「有没有带外那个键」**，而文本内联那两档压根不占键，`--help` 与反射签名结构上看不见（§3.6 成因 2）。更不该漏的一条：indextts2.5 的源码本机就装着，`indextts/infer_v2_5.py:39` 那条正则今天在 `D:\Project\tts_broker_openai_compat\engines\indextts2.5` 里，我却只查了 worktree 那份 `engines/` 就下了「没装」的结论（§3.6 成因 3） | 只有 **`overrides`（读音不进文本、走带外那份键）这一档只有 GSV**。`inline` 有 IndexTTS 2.5（`<字\|读音>`，`checkpoints/pinyin.vocab` 就是值域）；`phonemes` 有 CosyVoice 3（`[j][ǐ]` 一个音节成分一个括号，值域是那台分词器的 `special_tokens`）和 IndexTTS 2.0（裸后缀 `DE5`，模板给不出括号，读法由用户按那台的写法填）。Fish Audio 那对 `<\|phoneme_start\|>` / `<\|phoneme_end\|>` 只注册在分词器里、全仓没有构造点 ⇒ **未确认**，按第 13 行「问出来的」那一类处理，不靠我读代码定。⇒ 投递侧一行都不用改（`pron.modes` 三档 + `inline_template` 今天就表达得出），真正缺的是名片上那一段 `pron` 声明，以及 `pron` 探测要比 `language` 多出来的那一路来源；本机四张名片 `pron` 全空 |
| 15 | 「indextts 2.5 有 `--lang`，是平台可用的语种落点」+「这台名片自检过就说明跑的是 2.5」——§3.4 那 6 / 21 里的一台，和那张名片给人的印象 | 本机源码 [实测 2026-11-04]：`call.argv` 跑 `indextts.cli_v2 synth`，而 `_load_indextts2()` 加载的是 `indextts.infer_v2`（2.0 的类，`cli_v2.py:1505-1510`）；2.0 的 `infer()` 没有 `lang` 参、也没有读音解析（`infer_v2.py:371`，`SPECIAL_TOKEN_1/2` 与 `lang_to_token` 各 0 次命中）。`--lang` 只在 `infer_v2_5.py:1061-1082` 那个 `__main__` 演示入口上；`cli_v2.py` 全文对 `lang` 零命中 | 这台按平台今天那条 argv **语种落点与逐字读音两样都拿不到**（不是「有但名片没声明」，是入口不对）。名片自己的 `runtime.verify.imports` 检查 `indextts.infer_v2_5`、`call.argv` 用 `indextts.cli_v2` ⇒ 前后两段指向两套类。§3.4 的数按判据第二条降到 **5 / 21**；「值域拿不拿得到」相反地多了一条本机实测成立的来源（引擎常量 `LANGUAGES` 106 个码）。平台侧按 Owner 定的口径不加门控：多语言那一列填了 `--lang` / `--language` 就开栏（§3.7 末）；我这边要补的只有「填了但那条入口发不出去时那句人话」，见 §7 第 10 条 |

| 16 | 「`pron.notation` 那份八词的格不够，要扩成能表达「一串 token + 各自成员于闭集 + 分隔方式」」——我自己今天早上写的 §3.6「三处口径」第 ② 条，也是上一轮我向 Owner 汇报时点的那处「唯一需要真改设计的地方」 | Owner 2026-11-04 给的第二条做法把这件事换了层：投递语法不进名片，由**样式预设 + 定稿框**承担（「这里面的内容就是马上要发给引擎的字段了……我们也可以预设几种这样的样式」）。平台既然不再替引擎生成那份串，就不需要「先看懂这台怎么切音节」这一格 | `notation` 不动，继续只管「读法那一栏给哪种输入」。名片侧要补的是**几份 `inline_template` 预设**（`<字\|拼音>` 与括号逐成分那类），设计变更落在界面与出口，不落在契约键（§3.8、§7 第 13 条） |
| 17 | 「`lang_overrides` 今天只有一台且是私有键，升成平台词要等第二台」（§3.3 末那句），以及由此推出的「混说这件事的通用性受限于有没有带外逐段覆盖」 | Owner 定的第一条做法不依赖引擎自持混说：**复用平台已有的切段合成**（因为太长才有的那条：逐段一次请求、后端拼接），让每段带上自己的语种。这条通用性和「有没有第二台带 `lang_overrides`」无关，只和「这台有没有按请求的语种落点」有关（§3.8 第一条） | 「等第二台」那句作废：`lang_overrides` 保持 GSV 私有、不再欠一个平台词；通用的那把钥匙是 §7 第 12 条那一路。引擎自持混说那一支继续留着（没框语种就整段发），因为分段确实会切碎模型自己的连贯性 —— Owner 自己把这一价写在口径里 |

**要同步的去向**（PR 正文、issue、文档各在哪些行；行号按 2026-11-04 拉下来的正文数）：

| 承载 | 状态 | 不成立的具体位置 | 怎么处置 |
|---|---|---|---|
| PR #32 | OPEN + draft，base `refactor/periphery-cut2c-compare-slots`，head `refactor/periphery-cut3a-language-map`（`69261966`） | 标题就写着「名片 `languages` 表决定」；正文里 9 处按那张表写（新增 `lib/langCodes.js`、`resolveEngineProfile` 产出 `language_map`、`mapLanguage` / `legacyLangToEngine` 四条路径、契约文档新增「语种取值」一节、`_comment_languages`、`X-Text-Lang` 回报引擎写法） | 整篇作废重写：那一刀今天已经落成 §8 第 1 行的单数 `language` 段。分支自带 `lib/langCodes.js` 与按表写的 `languages.js`，和本机这份是两套形状 |
| PR #33 | OPEN + draft，base = #32 的 head | 正文按 `pron.preview` + 501 门控写；自带 diff 里 5 行新增提到 `languages` / `language_map`（`git diff base...head \| grep '^+'` 数的 [实测 2026-11-04]） | 见 §8 第 13 行：先定它是「只管校对栏」还是「也管预览」，再重写正文 |
| PR #34 / #35 / #37 / #38 | OPEN + draft | 自身 diff 里对 #32 那些名字的引用 = **0 行** [实测 2026-11-04] | 只是叠在 #32 的分支上：#32 一旦作废，这四条换 base（rebase）即可，正文不用改 |
| PR #40 | OPEN + draft，base `refactor/periphery-cut3d-why-empty` | 整页文档写的是 #32 那套机器（「平台语种码 → 名片 `languages` → 引擎分支」六层、`PLATFORM_LANGUAGES 见 lib/langCodes.js:6`、`/v1` 用 `mapLanguage` 而 `/api/generate` 用 `legacyLangToEngine`），自身 diff 8 行引用 [实测 2026-11-04] | 那一页要按 §8 第 1 / 8 / 9 行重写；重写前它只会教读者一套不存在的代码 |
| PR #31 | OPEN + draft（已挂起） | 正文多处按「名片新顶层键 `voice_defaults` 被否」叙述，并把行为挂在那个键上 | 键名部分照 §8 第 5 行：今天它压根不在白名单里，正文那几段应改成「没收这个键」而不是「加了又撤」 |
| PR #27 | OPEN + draft | 正文把 `pron_overrides` / `lang_overrides` 说成「由平台在切段时按段重映射」，并挂在 `payload_keys` 上 | 今天读音出口是 `pronDelivery.deliverText` 按 `pron.modes` 分流，`pron_mode` 是平台的请求词、不进 `payload_keys`（[lib/services/synthesisService.js:101](../lib/services/synthesisService.js)） |
| PR #28 / #29 / #30 | OPEN + draft | 干净：语种/读音契约不是它们的立论（#30 两处顺带提到「语种」） | 不用动 |
| issue #26 那份契约说明 | 评论 `6580565015`（2026-11-02 15:08，我发的） | 第 7 行「新增 2 个名片顶层键（`languages`、`pron`）」、第 15 行整行按「平台语种码 → 该引擎自己的写法」的表、第 57 行「`languages` 的读法已有测试钉住」 | 发一条更正，不改写历史：键名单数是 `language` / `pron`，`language` 只认 `param` / `choices` / `default`，平台不做语种之间的换算 |
| issue #26 正文 | 848 行 | §7.1 那段 JSON 与「`profile.language_map` 由名片产出；缺省 = 平台语种原样发」「服务端按名片 `languages` 换算」；§7.2「`pron.preview` 未声明 ⇒ 501」；`:604`「归一表全平台只有这一份：`lib/langCodes.js` 的 `toPlatformLang`」；`:759` `LEGACY_LANG_ALIAS`；`:746`/`:771` 对向导与模板的认知 | 正文是共用的，逐条改不动 ⇒ 同一条更正里点名这几节按 §8 作废；向导与模板那两处按 §8 第 11 / 12 行的实测说法修正 |
| `docs/ENGINE_ONBOARDING_CONTRACT.md` | 已合入 dev，本地这份未改 | §4「23 个键」与锚点、§9「界面按名片长」写窄了、全文没有 `language` / `pron` 两节；§2 那句「`text_lang` 必发」仍然成立，但要补一句它和 `language` 段无关 | 按 §8 第 10 行补一节；这本是对外那本，改它属于共享动作 |
| 本地已按这张表改过 | — | 本文件 §0 / §1.1 / §1.2 / §3.2 / §3.4 / §3.6 / §3.7 / **§3.8（新增，Owner 两条做法）** / §5 / §7 / §8；[`ONBOARDING_PLAN.md`](./ONBOARDING_PLAN.md) A54 那一行（含「逐字 / 音素级读音归 GSV 专属」那句作废）；[lib/engines/profile/languages.js](../lib/engines/profile/languages.js) 的两处注释（§8 第 9 行、第 2 行） | 已完成；§8 现在 **17 行**（第 16 / 17 行是本轮两条口径带出来的作废） |
| 真实仓库那份 `engines/indextts2.5/manifest.json` | 本机装着，属于名片那条线，我没动 | `call.argv` 与 `runtime.verify.imports` 指向两套类（2.0 的执行 / 2.5 的自检），语种落点与逐字读音在这条 argv 上都够不到（§3.7 [实测 2026-11-04]） | 只登记，不代改：那张名片填什么、`call.argv` 换不换，归名片那条线；平台按 Owner 口径不加门控（§3.7 末），我这边欠的是 §7 第 10 条那句人话 |
| 共享台账与 PR 正文的推送 | — | 上面「怎么处置」那一列里凡是写到 issue / PR 的，都是对外动作 | 等 Owner 撤销「先不push」并点头再发；#32 作废牵动六条子孙，重堆顺序也要他定 |

## 9. 2026-12-13 重排到 dev 尖 `fc198a72`（旧 base `bad7ffc1`）

Owner 拍板重排。旧 base 落在 11-01，dev 此后前进 **235 笔**，其中名片契约整版换代（三节 `registration` / `invocation` / `acceptance`，`CONTRACT_VERSION` 4），本线当时按扁平契约写的字段要跟着搬家。重排结果：**37 笔**代码提交逐笔重放，**21 笔台账提交不重放**（它们只改本文件与总台账的同一段，逐笔重演要重排 21 次编号）；台账合成本节与总台账 A160 / A161 两行。

**撞车只有四处，没有一处是语义打架**：

| 位置 | 两边各写了什么 | 解法 |
|---|---|---|
| `engines/gpt-sovits/manifest.json` | 本线把 `language` / `pron` / `weights[].switch` 写在名片顶层；dev 改成三节 | 两格与两条 `switch` 全部搬进 `registration`（静态声明，不启动引擎就能回答）；顶层 `param_keys` 段丢掉，dev 已收进 `invocation` |
| `lib/engines/contract.js` | 本线的 `profile.js` 读扁平视图的 `manifest.language` / `manifest.pron`；dev 的投影表不认识这两个键 | `REGISTRATION_KEYS` 加 `language` / `pron` 两项，`fromV011` 与 `toV011` 双向都通，下游一行没改 |
| `lib/engines/host.py` | 本线 `v != NO_SET_LANG` 滤掉「不指定」；dev 加了 `_is_absent` 空值判据与 `_apply_param_aliases` | 合成一次过滤：`not _is_absent(v) and v != NO_SET_LANG`，别名照 dev 的顺序在过滤之后应用 |
| `web/src/components/compare/CompareRow.jsx` | dev 写死 GPT / SoVITS 两个下拉；本线已按名片 `weight_slots` 逐个画 | 取本线的按位循环，间距走 dev 的 token |

**唯一被改判的一条**：`launchPlan.node.test.js` 里「位名用了但底模目录既没写也没选中 ⇒ 抛」不再成立。dev 把底模目录改成「下载记录 > 名片声明 > 约定兜底」恒有确定值（`checkpoints.resolveWeightsLocation`），dev 自己的守卫写着「不再抛」。那条测试改写成「按兜底展开成 `<底模>/<位名>`，不传字面量」，守的是同一个 need（传下去的不能是 `{llama}` 这种字面量）。

**SHA 对照（正文与各节里的旧 SHA 一律按这张表换算）**：

| 旧（`bad7ffc1` 之上） | 新（`fc198a72` 之上） | 提交 |
|---|---|---|
| `203bf053` | `f39abca8` | feat(profile): 名片收 language / pron 两格 |
| `cb1bb5f8` | `cf6afde4` | feat(pron): 读音投递三档出口（overrides / inline / phonemes） |
| `9658d60a` | `a133df14` | feat(web): 语言栏与投递方式按名片声明开门 |
| `d78197aa` | `180f0984` | feat(wizard): 语种落点探测 langProbe |
| `6ee22d37` | `f92176e1` | feat(lang): 语言栏加「不指定」这个显式候选 |
| `1879e797` | `729d7d65` | feat(lang): 选了不指定就不发那个语种键 |
| `b89d302b` | `9ab0c439` | feat(lang): 宿主的 argv 与反射两条出口接住「不指定」 |
| `5e2a732d` | `180ace3a` | style(test): 跨端那条注释去掉破折号 |
| `7e07a723` | `16af1d4f` | feat(server): 按语种折成语种族的纯函数 |
| `081daa50` | `c1b2282e` | feat(synthesis): 把按语种折族接进切段合成，每段带自己的语种 |
| `a6ced572` | `42851d6a` | feat(server): 折族时标点族跟着左邻，混说不必为句号多投一段 |
| `53b9e332` | `71704c61` | fix(synthesis): 撤掉出口那张语种换算表，改按原样透传 |
| `e529a652` | `a53e5ef0` | fix(web): 指南卡那处 language 说明改按原样透传写 |
| `0a225121` | `0eda155c` | fix(web): 框选语种候选改按名片取值范围，族写法投递不再被静默丢掉 |
| `9666bb1b` | `655f716d` | fix(web): 框选方块角上的短标记不再印出内部哨兵词 |
| `cc4c122c` | `c57c3cbe` | fix(web): 最终预览里没说法的位置按语言栏那一档，不再从中文起画 |
| `487ba784` | `f9b34011` | feat(wizard): 语种与读音两格收进「可选能力」区，成为那五类之后的第六、第七类 |
| `f5544859` | `a2e73df8` | fix(engines): 占位符词法收到一条，成对的花括号认不出名字就当场抛 |
| `8782a3fa` | `a2a0e60e` | fix(engines): 占位符词法收到一条，成对的花括号认不出名字就当场抛 |
| `eaf9d56d` | `7820897d` | fix(generate): /api/generate 按名片拼 cfg，声明的参数与 method 不再被丢掉 |
| `a37b373a` | `9ed72ec9` | fix(generate): 参数留空时接这台引擎上一次成功调用的值，接不到则原样送出去 |
| `aeb6d550` | `74738d19` | fix(generate): 界面上的沿用只认界面上的调用，机器入口那次成功参不进选 |
| `8ee8e334` | `d8e7618e` | test(generate): 落夹具的测试改用 harness 的输出根，不再另写一份项目布局 |
| `6c34490c` | `4d8a2588` | fix(generate): 参数格子里名片声明过的键按名片归一，与平铺值同一口径 |
| `31d5db13` | `8db62b3e` | fix(generate): 报错文案点名名片真实目录，注释与夹具不再替调用方说话 |
| `daf2ad16` | `d45a349e` | fix(weights): 非 GSV 引擎选了新权重不生效，也不报错 |
| `b93ab4e5` | `dfe38ad5` | fix(cache): 非 GSV 引擎换权重后仍命中上一次的音频 |
| `ea8db4d0` | `94716cdd` | fix(weights): 向导校验换权重位时按平台同一份地址判据，不再误拦能用的名片 |
| `7a6b9590` | `d8872636` | test(payload): 钉住第 3 步两道守卫的顺序，记号从格子来且名片有默认值时不许回填 |
| `c8c1b15e` | `e267f02f` | feat(generate): 权重下拉列这台引擎的全部模型，参考音频只跟音色下拉 |
| `105ad144` | `3c7037dc` | fix(routes): 配方钉住的权重按名片的位与 param 送，不再写死 GSV 那两个键名 |
| `8cf4b6fe` | `73abca21` | feat(recipe): 配方按名片的位名存权重，补齐 v4 那一格，不 bump schema |
| `34d99507` | `9c8953ff` | feat(web): Broker 换模型面板按名片画全 N 位，配方权重按位名读写 |
| `c4b054e5` | `74eb70a9` | refactor(routes): 删掉按角色取模型位那条路由，与它唯一的拆包函数 |
| `2e0c71ad` | `fa1ba7bc` | fix(recipe): 送空表 weights 表达得出「清空全部权重位」 |
| `255f6420` | `72838276` | refactor(compare): 模型轴按名片位读写与发送，不再写死 GPT/SoVITS 两字段 |
| `c01e4e03` | `a22cbb2b` | refactor(compare): 模型区按名片位逐个画下拉，栏标题用名片 label |

**状态**：37 笔在 `work/multiweight` 上，**未 push**；两道合并门（真机 GSV 出声、浏览器界面走查）仍未过，重排本身没有让任何一道通过。

## 10. 2026-12-13 外围第三批（#34 / #35 / #37）摘入 `work/multiweight`

这三条 PR 不在前 37 笔里：它们做的是「资产扫描约定」「底模候选」「空下拉诊断」，恰好是平台里最后两处写死 GSV 的地方。从她的链式分支按区间摘 8 笔（cut3c1 1 笔、cut3c2 3 笔、cut3c3 4 笔），**摘入 7 笔，跳过 1 笔**。

**跳过的那笔**：`ed349832`「换模型的角色筛法挪进纯函数并钉住」。它给 `voicesForEngine` / `voicesForModelRebind` 加按引擎筛音色，但两个调用方都已不在：生成页的筛选在她的 `e267f02f` 改成「全部音色」，Broker 面板的 Voice ID 下拉在 cut3c2 删掉。函数留下来只会是死代码。

**撞车两处**：

- 底模候选：她的实现是 `scan.json` 驱动（`base_models` 声明），dev 后加了「权重位形态」过滤（`kind: file|dir`）。合成一处，两个能力都在。
- 配方换模型面板：取 dev 的 `blocked` / `isCustom`（三种说不出理由的状态），她的 `modelVoices` 随 Voice ID 下拉一起删。

**补回一处回归**：dev 版 `resolveCheckpointsDir` 丢了 `models.checkpoints_env` 这一层（她的版本里有，变量名由名片给，平台不认识具体名字）。这把「底模目录可以被环境变量指到别处」整条能力删掉了，而 cut3c2 的 `voices.platform` 用例正依赖它。补回（env 排在下载记录之前），加两条守卫钉住「env 顶掉记录与声明」「没设 env 就照旧按记录走」，随 `9ff21664` 一起进。

**结果**：GSV 的底模候选改由 `engines/gpt-sovits/scan.json` 声明；其余 13 台**名片没声明权重位**（不是解析丢了，逐台查过 `registration.weights`），所以底模下拉对它们不出现，是数据缺、不是机制缺。

**测试**：`assetScanner` / `assets` / `routes/assets` / `server/assets` / `checkpoints` / `modelPickers` / `broker` 这一片 384 条全绿。

## 11. 2026-12-13 真机：voxcpm 按名片位合成出声

机制要能证明，只能真跑。这一轮把工作树挂上引擎（junction），起了服务，用 `voxcpm` 合成两次：

| 次 | 请求 | 结果 |
|---|---|---|
| 1 | `voice=__base__`，`control` 给一句声音描述（design 模式，不吃参考音频） | 200，307244 字节，单声道 48 kHz，3.20 秒 |
| 2 | `voice=texas-test`（指向 `assets/Texas` 的参考音频） | 200，368684 字节，48 kHz，3.84 秒 |

第二次的 `meta.json` 里记着 `weights: [{name: "lora", label: "LoRA", value: "", path: ""}]`：这一位来自名片，值为空表示没选。`/api/engines` 也照名片回：GSV `2 位 / 语种 text_lang / 读音 overrides`，voxcpm `1 位 / 无语言无读音`。

**`voxcpm` 补的那一位**：`--lora-path` 是它唯一能按请求换的权重（底模由 `--model-path {checkpoints}` 在 argv 上给）。声明成 `registration.weights[] = { name: lora, param: "lora-path", applies_at: call, kind: file }`，候选落点 `assets/<角色>/models/voxcpm/lora/`。没放文件时这一位空着，界面照实说，不挡合成。

⚠️ **名片不进 git**：`.gitignore:263` 是 `engines/*/`，除 `gpt-sovits` 外所有引擎目录都在忽略里。所以这一位是**本机安装数据**，真机验过、能提交的只有代码。

**其余引擎逐台查过，没有可声明的东西**：

- `fish-audio` 只有 `checkpoints/s2-pro` 一份，`--checkpoint-path` 没有第二份可选
- `index-tts` 的 `model-dir` 与 argv 的 `{checkpoints}` 是同一个开关（底模通道），`emotion-weight` 在 cli 里没有语义说明，不瞎声明
- 剩下 10 台（piper / kokoro / Spark-TTS / zipvoice / cosyvoice / KittenTTS / MeloTTS / coqui-xtts / gpt-sovits-fresh / gpt-sovits-wizard）连模型类开关都没有

⇒ 本机 14 台里真正有可切换权重的只有 GSV（2 位）与 voxcpm（1 位）。其余「没有」是事实，界面正确地不画入口。

**顺带修的一处**：`lib/assetScanner/scan.js` 三处按 `isDirectory()` 过滤，与 registry 同一个坑（junction 报 `isSymbolicLink()`），不修的话挂过来的角色在资产列表里全消失、合成报 `Unknown voice`。已改并加守卫（`3ba8be20`）。

## 12. 2026-12-14 多语言辐射的普查与 coqui / zipvoice 补齐

**普查（14 台）**：声明了 `language` 的只有 GSV。逐台看参数表 / argv / init_args：

| 引擎 | 语种类开关 | 判定 |
|---|---|---|
| coqui-xtts | `language`（select，17 个取值） | 有但没声明 |
| zipvoice | `lang`（espeak 语言标识，默认 en-us） | 有但没声明 |
| MeloTTS | `init_args.language`（构造期） | 走 `params.load_time`，不是 `language` 段 |
| voxcpm | `timestamp-language`（ASR 对齐用） | 不是合成语种 |
| 其余 9 台 | 无 | 一个模型一语种或自动判断，没有可换的格 |

**补的两台**：`maps.text_lang` 指向引擎自己的键，`language` 段给取值域与默认（coqui 17 个、zipvoice 5 个），真机 `coqui` 出 200：149068 字节、24 kHz、3.10 秒。

**撞出来的两个结构性障碍**：

1. **参数表那一格不能删**。宿主的 python 出口按 `params.call_time` 切 kwargs（`host.py:1626`：`call_params = {k: body[k] for k in body if k in call_time}`）。只写 `language` 段、把参数表那格删掉，请求发得出，宿主却把这个键当成没声明、不进 kwargs，上游报 `Model is multi-lingual but no language is provided`。所以「向导里 `declareLang` 一次写四处」是有原因的：参数表那格同时是宿主 kwargs 的白名单来源。
2. **宿主不认 maps 映射键**（已修 `097d7775`）：白名单原先是 `CORE_KEYS | call_time | load_time`，不含 `maps.values()`。http 形态不经过宿主，所以 GSV 一直好；换一台 python 引擎就报「参数拼错了」。这个洞只在 python / cli 形态上暴露。

**遗留**：参数面板与语言栏现在会同时出现同名的一格（两个编辑口），这一格在 `parameters[]` 里的职责是喂宿主的白名单，不该再让人编辑，待与「参数面板排除 `language.param`」那一刀合并。`MeloTTS` 的语种走构造期，要落 `params.load_time`，本轮没做。

## 13. 2026-12-14 逐字校对能不能迁移：两层要分开说

「逐字校对」在 GSV 上是两件不同的事，混在一起谈会得出错误结论。

**第一层：逐段语种**（框选某几个字是什么语言 → 折族切段 → 每段带一个 `text_lang`）。这是平台侧的切段能力，判据只有一条：这台引擎有没有语种落点。coqui / zipvoice 补完 `language` 段就能用；GSV 本来就能用。**这一层辐射得出去。**

**第二层：逐字读音**（每个字一个拼音/音素，改的是发出去的文本或一次调用的覆盖）。这一层取决于引擎的 G2P 有没有注入点。三档投递里：

| 引擎 | 收哪一档 | 依据 | 验证 |
|---|---|---|---|
| gpt-sovits | `overrides`（带外键 `pron_overrides`） | 它自己的 `pron_correction.set_context` 在 g2p 的 chokepoint 上逐词替换 | 早已在用 |
| index-tts | `inline`（文本内联 `<字\|读法>`） | `infer_v2_5.py` 的 `apply_pronunciation_annotations` 把 `<行\|XING2>` 转成 `<\|SPECIAL_TOKEN_2\|>XING2<\|SPECIAL_TOKEN_2\|>` | ✅ 本轮真机：`pron_mode=inline` + `{"zh":{"@0:行":"xing2"}}`，200，74796 字节 / 22.05 kHz / 1.70 秒 |
| cosyvoice | 未定 | `frontend.py` 的 `set_lang_type('pinyinvg')` 是分词器按拼音处理，不是「一次调用覆盖读音」的入口 | 未验证 |
| 其余 11 台 | 不收 | 没有读音类开关；coqui 的 XTTS、zipvoice 的 espeak、MeloTTS 的 G2P 都不暴露注入点 | — |

**平台侧已经通**：`deliverText('行走', {modes:['inline'], inline_template:'<{word}|{reading}>'}, 'inline', {zh:{'@0:行':'xing2'}})` 产出 `<行|xing2>走`，套上 1 处、无漏。index-tts 的 `inline_template` 就照它自己的语法写，平台不编语法。

**迁移不出去的那一半**：读音**候选**。候选由引擎自己的 `/pron/preview` 给（GSV 有），index-tts 没有这个接口，读法只能人填。界面那一栏对 index-tts 要能接受手填，不能只画候选下拉。

⇒ 「逐字校对能辐射到全部引擎」不成立：**逐段语种能，逐字读音只有 GSV 与 index-tts 两家**，其余引擎的 G2P 没有注入点，这是引擎事实，不是平台没做。

## 14. 2026-12-14 订正 §13：cosyvoice 不是「未定」，index-tts 也不是唯一

§13 里我写了「cosyvoice 未定」与「其余 11 台不收」，**前一句是错的**，而且错在方法上：我没查 `平台外围.md` 里已经讨论过的结论就下了判断。那份记录里 Owner 当年就指出过：

> 跟hark讨论了一会儿，发现你的侦察有缺口，cosyvoice3 和 indextts2.5 都是支持逐音素校准的，cosyvoice3 是这样，比如 `给予` 可以输入成 `[j][i]予`，我这里没带声调，模式上是声母+韵母。indexTTS2.5 则是 `<字|拼音>` 的形式，你去核实一下。

**本机确实是 CosyVoice3**：`checkpoints/cosyvoice3.yaml` + `CosyVoice-BlankEN`，`CosyVoice3Tokenizer` 的 `additional_special_tokens` 里有一整套中文声母/韵母控制符（`[j]`、`[iē]`、`[à]`…）和 CMU 音素（`[AA]`、`[AA1]`…）。官方写法 `报道[j][ǐ]予好评` 与记录里的说法一致。

**平台侧表达已经通**，只是要用对档位：

| 引擎 | 档位 | 模板 / 读法形状 | 平台验证 |
|---|---|---|---|
| gpt-sovits | `overrides` | 带外键 `pron_overrides`，读法由引擎 g2p 解释 | 一直在用 |
| index-tts | `inline` | `<{word}\|{reading}>`，原字留在标记里 | `deliverText('行走', …, 'inline', {'@0:行':'xing2'})` → `<行\|xing2>走` |
| cosyvoice3 | `phonemes` | `{reading}` 整字替换，读法填 `[声母][韵母]` | `deliverText('给予', …, 'phonemes', {'@0:给':'[j][ǐ]'})` → `[j][ǐ]予` |

**为什么 cosyvoice3 不能走 inline**：`parsePron` 要求 `inline_template` 必须含 `{word}`（否则「拼出来的文本要么丢了原文那段、要么丢了读法」）。CV3 的语法恰恰是原字不出现、整字换成括号串，那是 `phonemes` 档的定义，不是 inline 的。上一轮我卡在「inline 模板写不出 `[声母][韵母]`」就判成「表达不了」，是没看这一档的语义。

**真机待查的一处**：cosyvoice 带 `[j][ǐ]予` 发出去，宿主回 400 `'text' is required and must not be empty`。这是宿主 `do_POST` 的 `body.get("text")` 校验，与读音本身无关（text 是 `[j][ǐ]予`，非空）。要么平台发出去的键名与宿主取的键名对不上，要么这条 400 是别处的既有毛病。下一步查这一处，通了才算 CV3 真机过。

**结论订正**：逐音素校准不是 GSV 专属，也不是「只有 GSV 与 index-tts」——GSV、index-tts、CosyVoice3 三家都能用，各有各的档位。其余 11 台确实不收（它们的 G2P 没有注入点），这一句保留。

## 15. 2026-12-14 400 的根因，与「做不了」和「没开通」的分档

### 那个 400 是什么

`'text' is required and must not be empty` 是**宿主**回的不是引擎回的（`host.py:1808`）。它按 canonical 读 `body["text"]`，而 cosyvoice 的名片同时写了：

- `maps.text = "tts_text"`（平台按 maps 把文本发成 `tts_text`）
- `bind.text = "tts_text"`（宿主按 bind 再把 canonical `text` 换成 `tts_text`）

同一个名字被映射两遍：平台发出去的键叫 `tts_text`，宿主读的键叫 `text`，于是读到空。http 形态靠 maps 直接发键名、python 形态靠 bind 转，两条路不该重叠——coqui / MeloTTS / KittenTTS 都没有 `maps.text`，所以它们一直没事。

删掉 `maps.text` 后真机通：`200`，34604 字节 / 24 kHz / 0.72 秒（`text=给予`，`pron_mode=phonemes`，`{"zh":{"@0:给":"[j][ǐ]"}}`）。

### 分档：引擎做不了 vs 我们没开通

| 引擎 | 引擎能力 | 我们开通了吗 | 依据 |
|---|---|---|---|
| gpt-sovits | 能（g2p 逐词替换） | ✅ `overrides` | 一直在用 |
| index-tts | 能（`<字\|读法>`） | ✅ `inline` | 真机 200 |
| cosyvoice3 | 能（`[声母][韵母]`） | ✅ `phonemes` | 真机 200 |
| **kokoro** | **能（直接喂音素串）** | ❌ **没开通** | `KModel.forward(phonemes: str)` + 官方 `examples/phoneme_example.py` 给 IPA 串直接合成 |
| piper | 不能（音素在内部管线，CLI 只收文本） | — | `__main__.py` 没有 phoneme 入参，`phonemes_to_ids` 不暴露 |
| MeloTTS | 不能（pypinyin 自动拆分，无覆盖入口） | — | `melo/text/chinese.py` 的 `_g2p` / `_get_initials_finals` 是内部转换 |
| coqui-xtts | 不能（字符级 tokenizer，不收音素） | — | XTTS 的 `tts_to_file` 没有读音入参 |
| fish-audio / Spark-TTS / KittenTTS / voxcpm / zipvoice / gpt-sovits-fresh / gpt-sovits-wizard | 不能 | — | 没有读音类开关，G2P 不暴露注入点 |

⇒ 「其余 11 台不收」这句太粗：**kokoro 是「能做但我们没开通」**，其余才是「引擎本身做不了」。前者是我们欠的，后者不是。

## 16. 2026-12-14 整段音素走抽象层，不是给 kokoro 开特例

kokoro 能直接吃音素串（`KModel.forward(phonemes: str)`，官方 `examples/phoneme_example.py`），但它的 CLI (`kokoro/__main__.py`) **只有 `--text` / `--input-file`**，音素入口只在库 API 层。所以「给它加个参数」这条路走不通，而且那也不是抽象层的做法。

**这一刀加的是槽位，不是引擎分支**：`call.bind.phonemes`

| 层 | 改了什么 |
|---|---|
| 契约 | `BIND_SLOTS` 从四个槽位变五个（`text` / `phonemes` / `ref_audio` / `ref_text` / `output_path`），`host.py` 与 `hostProfile.js` 两张表同改，两边一致的守卫原本就在 |
| 投递 | 请求带 `phonemes` ⇒ `buildTtsPayload` 带上它并删掉文本键；宿主按 `bind.phonemes` 塞 kwargs，cli 形态走同一张槽位表 |
| 校验 | 名片没声明却带 `phonemes` ⇒ 400 `PHONEMES_NO_LANDING`；同时带 `pron_overrides` ⇒ 400 `PHONEMES_CONFLICTS_PRON`（一个改字、一个整段不发文本） |
| 宿主 | `needs_text` 让路：有音素串时不再要求 `text` |

**与 `pron` 的分界**：`pron` 改的是文本里的某几个字（平台拼标记）；`phonemes` 是**整段不发文本**。两条路互斥，同时给就拒。

**kokoro 还差什么**：它得先能从 cli 形态换成 python 形态（或加一个 CLI 侧的适配入口），因为 `generate_from_tokens` 返回的是 generator、要的构造参数也不是 argv 能给的那些。那是接入工作，不在这一刀里。抽象层这头已经通了：名片写 `call.bind.phonemes` 就接入，不用改 `lib/`。

**守卫**：`hostEnginePython` 真跑一次 `build_cli_argv`，钉住「音素开关上线、文本开关不上线」；`nails` 反选一台没有该槽位的引擎，钉住 400 且没有走到引擎。

## 17. 2026-12-14 抽象再扩一格：对象产出的 generator_item，以及 kokoro 的进展

### 为什么不是「给 kokoro 加个参数」

kokoro 的 CLI (`kokoro/__main__.py`) 只有 `--text` / `--input-file`，音素入口只在库 API：`KPipeline.generate_from_tokens(tokens: str, voice: str, speed=1) -> Generator[Result]`。`tokens` 是**一整串音素**（≤510），内部逐字符查 vocab；逐段的是输出（generator 一次 yield 一段）。

所以要做的是「让名片能声明『上游 yield 出来的对象，音频在某个属性上』」，不是为它开分支。

### 加了什么（都进 `lib/`，与引擎名无关）

| 位置 | 变化 |
|---|---|
| `call.generator_item` | 新增形状 `"attrs"`，写成对象：`{"shape":"attrs","audio":"output.audio","sample_rate":24000}`。编码约定与 `"dict"` 相同（归一化浮点，宿主缩放），区别只在取值路径。字符串写法仍只给没有参数的形状，`"attrs"` 写成字符串当场拒 |
| `profile` | 透出 `call.bind`：调用方判断「这台引擎收不收这个请求」需要它，此前只能自己再解析一遍名片 |
| 平台 `text` 必填 | 音素那一趟放行（`phonemes` 非空即可） |
| 宿主 | `bind["text"]` 不再是必填键：只声明 `phonemes` 的引擎不该 `KeyError` |

守卫：`attrs` 的对象写法原样交给宿主；真跑 `host.py` 断言按路径取到音频、采样率取常量；两张 `GENERATOR_ITEM_SHAPES` 名字一致。

### kokoro 名片的改造（本机数据，不进 git）

`invocation` 从 `cli` 换成 `python`：

- `init_chain`：先 `KModel(repo_id, config={checkpoints}/config.json, model={checkpoints}/kokoro-v1_0.pth)`，再把它当 `$kmodel` 传给 `KPipeline(lang_code="a", model=$kmodel)`——全程离线，`checkpoints/` 里有 `kokoro-v1_0.pth` + `config.json`
- `method: generate_from_tokens`，`bind: {phonemes: tokens}`，`returns: generator`，`generator_item` 用上面那个 `attrs`
- 参数名改成 `speaker` 而不是 `voice`：`body.voice` 是平台的音色 id，同名会被平台先解构成音色，引擎收到 `__base__` 这种值；`param_aliases: {speaker: voice}` 再折回上游真正的参数名
- 声线值写成 `checkpoints/voices/<名>.pt`：`load_single_voice` 见到 `.pt` 结尾就直接读文件，不去 HF 拉
- 补 `payload_keys: ["speaker","speed"]`：平台的 `applyEngineKnobs` 只放行 `payload_keys` 里的键，不声明的话参数在界面上能改、请求里被静默丢掉

### 真机进度：引擎起来了，合成还差一步

宿主报 502，traceback 落在 `pipeline.py:269`（`pack = self.load_voice(voice).to(model.device)`）。用引擎自己的解释器直接跑 `generate_from_tokens(tokens=..., voice='checkpoints/voices/af_heart.pt')` 是**成功**的（产出一块 `Result`，audio 在 `.output.audio`），所以问题在宿主这一侧的调用参数，不在引擎。错误正文被 `diagnose` 的 clip 截断，看不到末行，下一步要么抬 clip 上限、要么在宿主里把 kwargs 落一行日志。

⚠️ 交付状态要说清：**抽象层这一刀是完整的（守卫绿、234 条里 233 绿、唯一红是既有的 meta 字段基线）**，但 **kokoro 真机出声还没过**——它目前是「改了形态、引擎能上线、合成在 last mile 报 502」。

## 18. 2026-12-14 那个 502 的根因：cwd 是项目根，不是引擎目录

放大 trace 之后一眼就看到了，不是 `voice` 没传，也不是 attrs 形状的问题：

```
FileNotFoundError: [Errno 2] No such file or directory: 'checkpoints/voices/af_heart.pt'
```

链路：`load_voice(voice)` → `load_single_voice('checkpoints/voices/af_heart.pt')` → 见到 `.pt` 结尾直接 `torch.load(f)` → 从**进程 cwd** 解析相对路径 → 找不到。

宿主的 cwd 由 `_resolve_cwd` 算，读的是 `registration.environment.cwd`，**相对项目根**解析。kokoro 名片里写的是 `"."`，于是 chdir 到项目根，而路径按引擎目录写。

`"."` 是 cli 时代留下的：那时 argv 里的 `{checkpoints}` 是绝对路径，相对路径那条路根本没被走过。python 形态一上来就踩了。

改成 `environment.cwd: "engines/kokoro"` 之后真机通：**200，96044 字节 / 24 kHz / 2.00 秒**（`text` 空 + `phonemes` 一整串 + `speaker=checkpoints/voices/af_heart.pt`）。

⇒ kokoro 现在是第四家能用逐音素校准的引擎，而且这一家的接通**没有写一行 lib 代码**：`generator_item.attrs` + `init_chain` + `bind.phonemes` 三件现成的抽象就够了。

### 顺带记两个踩过的坑

1. `registration.environment` 是严格白名单，不认 `_comment_*`：注释要写在 `registration` 那一层，写进 `environment` 会 `ENGINE_MANIFEST_INVALID_VALUE`。
2. 参数名不能叫 `voice`：`body.voice` 是平台的音色 id，同名会被平台先解构成音色，引擎收到 `__base__`。用 `speaker` + `param_aliases: {speaker: voice}`。
3. 参数要进请求体得先在 `payload_keys` 里报到（`applyEngineKnobs` 只放行那些键），不声明则界面上能改、请求里被静默丢掉。

## 19. 2026-12-14 前端兼容：整段音素输入框按名片声明出现

后端 `/api/engines` 多吐一个 `phoneme_input`（来自 `profile.bind.phonemes`），只吐布尔不吐落点名：往哪个键送是宿主的事，界面不该知道。它没并进 `declared_inputs`——那张表只收 `device` / `audio_ref` / `output_format` 三种“平台控件喂值”的角色，音素串是整段替换文本的那条路。

生成页按这个字段画输入框（复用 `.field` / `.field-label` / `.control` / `.field-hint`），提交时带 `phonemes`，空串不发；文案写明两条判据：原样交给引擎、不与逐字读音覆盖同用。

**顺带修一条测试断言**：`mapped_keys` 是 maps 的键（平台的词），`language.param` 是映射到引擎的值；拿 param 去比键名等于要求“引擎写法恰好和平台词同名”，异构引擎（coqui 的 `language`、zipvoice 的 `lang`）必然红。守的是“语言栏有路发出去”：maps 里有没有 `text_lang` 那一条。

**验证到哪一步**：路由测试 26/26；JSX 用 esbuild 编译通过；`/api/engines` 实测 14 台里只有 kokoro 的 `phoneme_input=true`；按前端形状发请求（text 空 + phonemes + speaker）真机 200。**渲染本身没做视觉走查**：当前会话没有浏览器工具，我不会拿静态文本断言冒充“看过了”，需要人工打开前端选 kokoro 确认那一格的位置与文案。

## 20. 2026-12-14 PR 与遗留清理

- push `work/multiweight`，开汇总 PR **#44**（dev ← work/multiweight，仓库 squash merge 开启，标题带 `feat(...):`）。正文按 Owner 习惯：要点列表、只回答要不要合、末尾 AI 标识。
- push 前关键测试 463 条：462 绿，唯一红是 meta 字段集合那条。
- **清掉基线红**：`platform_warnings` / `engine_output` 是 `transparency()` 的条件字段（有警告、有窗口增量才出现），原先把它们算进「必有集合」，结果取决于盘上第一台引擎的名片写没写 `call.seed`。测试改成必有集合照钉、条件字段只在其出现时钉形状；变异验证（删必有字段 `ref_audio`）会红。
- **清掉 CompareRow 摘要只算两位**：抽出纯函数 `compareModelLabel(slots, weights, models, voiceId)`，按名片位长逐个拼；预置组合仍报 label，跨角色混搭逐位拼「角色 / 权重名」，空位不编名字。守卫造三位引擎，变异验证（循环改回只取两位）会红；删掉组件里随之失效的 `gptPath` / `sovPath` / `slotA`。
- 两条已 push，PR #44 随之更新到 85 笔。

**未做**：MeloTTS 的 `load_time` 语种不是小修——平台现有 `load_time` 通道是给权重位用的（`launch_weights` → 重开换模型），语种在 `init_args.language` 写死，要让界面可切换得新增「语言栏 → 构造参数」的跨前后端投递链路。属新链路，单独立项。
