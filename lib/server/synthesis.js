'use strict';

// 合成核心：拼请求体、切权重、逐段推理，以及种子与参考音频的解析。
// _weightSwitch（按名片换权重，跳过已驻留的权重）与 segmentCache（分段结果复用）
// 由 createSynthesisInstance 构造后注入，本模块不自己 new。
// 全模块只用平台的词（reference_audio / reference_text 等），引擎自己的键名一律问名片要。

const fs = require('fs');

const { gsvPost } = require('../gsv/client');
const { postToEngine } = require('../engines/engineChannel');
const { assembleEnginePayload, engineKey, NO_SET_LANG } = require('../engines/payload');
const { deliverText } = require('../engines/pronDelivery');
const { applyEngineKnobs } = require('../engines/paramTable');
const { inferWithCache } = require('../cache/cachedInference');
const { upstreamFailure, emptyAudioFailure, isTransportError, transportFailure } = require('../engines/upstreamError');
const pathResolver = require('../pathResolver');
const { resolveRefPath } = require('./paths');
const { firstRefAudio } = require('./refAudio');

// engineSupervisor：走 stdio 的引擎要向它要管道。没给（测试夹具、老接线）时只有走 HTTP 的引擎能合成。
function createSynthesisModule({ _weightSwitch, segmentCache, engineSupervisor = null }) {
  // 种子解析：把随机种子请求（-1 / 空 / null / 非法）换成一个具体的 [0, 2^32-1] 范围内的整数；
  // 合法的非负整数原样透传。在写 meta.json 之前就定下来，落盘的种子就是实际用的那个。
  function resolveSeed(seed) {
    const n = typeof seed === "number" ? seed : parseInt(seed, 10);
    return (Number.isInteger(n) && n >= 0) ? n : Math.floor(Math.random() * 0x100000000);
  }

  // 解析参考音频与参考文本，落到本机磁盘上真实存在的东西，与具体是哪台引擎无关。
  // 返回的是平台的词（reference_audio / reference_text），不是任何引擎的键名：
  // 直接读引擎自己的键名，在一台不叫这个名字的引擎上会拿到 undefined，静默失败。
  function resolveReference(cfg) {
    let refAudio = cfg.reference_audio || "";
    let refText = cfg.reference_text || "";

    // 没配参考音频时，从资产里自动取第一条匹配到的切片。
    if (!refAudio) {
      const seg = firstRefAudio(cfg.id || cfg.voiceId || "");
      if (seg) {
        refAudio = seg.reference_audio;
        // 请求里已带参考文本时以请求为准：切片里的文本只是缺省来源，
        //   覆盖掉手工值等于「填了也没效果」，而且不报错。
        if (!refText && seg.reference_text) refText = seg.reference_text;
      }
    }

    // 相对路径转绝对路径：引擎是独立进程，工作目录与本进程不同，相对路径过去就找不到文件。
    if (refAudio && !refAudio.includes(":\\") && !refAudio.startsWith("/")) {
      refAudio = resolveRefPath(refAudio);
    }

    return { reference_audio: refAudio, reference_text: refText };
  }

  // 拼请求体：平台备料，名片说怎么摆。engine 必传，不传当场抛：
  // 可选的引擎参数会让每个新调用点都能忘了传，而忘了传不报错，报出来的却是另一台引擎的原话。
  // @param {string} text     要合成的文本
  // @param {object} cfg      合成配置（键名是历史遗留的形状）
  // @param {object} engine   resolveEngineProfile 的产物。必传。
  function buildTtsPayload(text, cfg, engine) {
    if (!engine) {
      throw new Error(
        "buildTtsPayload: engine is required — 平台没有默认引擎。" +
        " 调用方必须先解析出这次要打哪一台（resolveEngineProfile(engine_id)）。"
      );
    }
    const profile = engine;
    const { reference_audio, reference_text } = resolveReference(cfg);

    // 读音的出口就在拼请求体之前这一处：发出去的那份文本由名片的 pron 段决定，
    // 而不是由界面画了什么决定。三条发送路径（分段 / OpenAI 兼容 / 流式）都经过这里，
    // 所以不存在「一条改了、另两条没改」那种分叉。
    // 原文由调用方留着：切分与字数预算都在原文上（见 lib/util/positionOverrides.js 的段内坐标）。
    const delivered = deliverText(text, profile.pron, cfg.pron_mode, cfg.pron_overrides);

    // 平台的词。右边这些 cfg 字段名是历史遗留的形状，但它们是平台内部配置对象的字段，不是发出去的键名。
    const canonical = {
      text: delivered.text,
      // 「不指定」不许走这条回落：右边那一句是「没人填的时候平台给一个可用的语种」，
      // 而这一档说的是「这一次不把那个键发出去」；回落一走，不发就变成发一个平台定的值。
      // cfg.language 也要一起判：配方存的就是那一个字段，老形状的 cfg 只带它、不带 text_lang。
      // 判完仍然把这个记号原样交下去，由 payload.js 在四条写入路径上都不写那个键。
      text_lang: cfg.text_lang === NO_SET_LANG || cfg.language === NO_SET_LANG
        ? NO_SET_LANG
        : (cfg.text_lang || cfg.language || "ja"),
      reference_audio,
      reference_text,
      reference_lang: cfg.prompt_lang || cfg.language || "ja",
      speed: cfg.speed_factor,
      seed: cfg.seed,
      media_type: cfg.media_type,
      aux_reference_audio: cfg.aux_ref_audio_paths,
    };

    const payload = assembleEnginePayload({
      profile,
      canonical,
      cfg,
      engineParams: cfg.engine_params,
    });

    // 辅助参考音频转绝对路径：与主参考音频同样解析，不依赖引擎的 cwd 恰好等于 APP_DIR。
    // 键名问名片要，不写死。没有这个概念的引擎（maps 里没这一行）整段跳过，而不是塞一个它看不懂的键。
    const auxKey = engineKey(profile, "aux_reference_audio");
    if (auxKey && Array.isArray(payload[auxKey]) && payload[auxKey].length) {
      payload[auxKey] = payload[auxKey]
        .map((p) => {
          if (p && typeof p === "object") {
            const r = pathResolver.resolveManagedRef(p, {});
            return r.ok ? r.path : "";
          }
          return resolveRefPath(p);
        })
        .filter((p) => p && fs.existsSync(p));
      if (payload[auxKey].length === 0) delete payload[auxKey];
    }

    // method 不属于任何引擎的参数，名片不收集也不透传，因此在这里单独写入请求体，并随其余键一起进音频缓存的指纹。
    // 表外值怎么处理由宿主决定：host.py 托管的引擎返回 400，其余引擎按各自的请求模型处理，多余字段通常被静默忽略。
    if (cfg.method !== undefined) payload.method = cfg.method;

    // 整段音素：调用方自己给了读音串，平台不再发文本 —— 文本会再过一遍上游的 G2P，
    //   那一步正是要绕开的。键名是平台的词，不走 maps：往哪个槽位送由名片的
    //   call.bind.phonemes 说，宿主负责转。
    if (cfg.phonemes) {
      payload.phonemes = String(cfg.phonemes);
      const textKey = engineKey(profile, "text");
      if (textKey) delete payload[textKey];
    }

    return payload;
  }

  async function switchModels(cfg, engine) {
    // 切权重必须成功后才推理：失败则抛错，避免静默地用旧模型或半加载的模型合成。
    // 相同权重的合并由共享的 WeightSwitch 负责：请求的权重已在引擎中时，跳过该次切换请求。
    // engine 是本次请求解析出的名片：切换权重发给该引擎，地址取决于名片。
    return _weightSwitch.ensure(cfg, engine);
  }

  async function generateOneSegment(segmentText, cfg, engine, out = {}) {
    const payload = buildTtsPayload(segmentText, cfg, engine);
    // 辅助参考音频在 buildTtsPayload 里已经解析成绝对路径并按存在性过滤过，
    // 别在这里把 cfg 里的原值再塞回去，那会把解析好的路径打回项目相对路径。
    // 名片门控：这台引擎的 payload_keys 上没有这个键就不发，通用宿主对不认识的键
    // 直接 400（lib/engines/host.py），硬塞过去等于必然失败。
    const _profile = engine;
    applyEngineKnobs(payload, _profile, cfg);

    // 复用缓存的取值点就在这里，位置是刻意的：payload 已经拼完（buildTtsPayload 与 applyEngineKnobs
    // 都过了），马上就要发出去。这一刻 payload 里有且仅有这次推理的全部输入，指纹它，
    // 「漏一个键」在构造上就不可能发生。
    // 别把这段搬到 synthesisService 的分段循环里：那里手上只有 cfg，得自己再拼一次 payload，
    // 那就是第二条装配线，迟早和真的这条漂开，而漂开的症状是返回一段错的音频且不报错。
    // out 是出参不是返回值：改返回值形状会拖下水所有测试用的假 generateOneSegment。
    return await inferWithCache(
      segmentCache,
      { profile: _profile, payload, cfg },
      () => _inferOneSegment(payload, cfg, engine, _profile),
      out,
    );
  }

  // 真正去推理这一段（缓存未命中时才会被调用）。
  async function _inferOneSegment(payload, cfg, engine, _profile) {
    // 引擎跟着请求走：谁发过来的 engine，就发到谁的地址、用谁的超时。
    // 传输层失败要单独接：ECONNREFUSED 原样抛出来既没有 upstreamBody 也没有引擎身份，会落到通用兜底，
    // 用户只看到 "Internal server error"。
    let ttsRes;
    try {
      // 一律用 _profile（= 必传的 engine）：落到哪台在这一行看得见，也能被日志和报错点名。
      // 走 HTTP 还是走管道由名片推出的 transport 决定，见 lib/engines/engineChannel.js。
      ttsRes = await postToEngine({ profile: _profile, supervisor: engineSupervisor, httpPost: gsvPost,
        path: "/tts", payload, timeoutMs: _profile.timeout_ms });
    } catch (err) {
      if (isTransportError(err)) {
        throw transportFailure(_profile, err,
          { baseUrl: (engine && engine.base_url) || _profile.base_url });
      }
      throw err;
    }
    if (ttsRes.statusCode >= 400) {
      throw upstreamFailure(_profile, ttsRes.statusCode, ttsRes.body.toString());
    }
    const audioBytes = ttsRes.body;
    if (!audioBytes || audioBytes.length === 0) {
      throw emptyAudioFailure(_profile);
    }
    // 交出去的是引擎原样吐回来的字节，不是 toPcm16Wav 之后的。存进缓存的也就是这一份：
    // 指纹算的是 payload（引擎的输入），条目就该是引擎的输出，一进一出对得上。转码是调用方的事。
    return audioBytes;
  }

  return {
    resolveSeed,
    resolveReference,
    buildTtsPayload,
    switchModels,
    generateOneSegment,
  };
}

module.exports = { createSynthesisModule };
