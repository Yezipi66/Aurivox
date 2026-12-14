// v3 recipe path classification.
// Rewrites the managed fields on a recipe create/update body (the two legacy weight
// fields, reference_audio, aux audio, and the per-slot weights table) into structured
// { base, path } objects with field-aware external permissions.

const { normalizeModelPath, importCustomRefToAsset } = require("./paths");
const pathResolver = require("../pathResolver");
const { isPlainObject } = pathResolver;

function classifyRecipeManagedFields(body, { targetV3, allowExternalModels, allowExternalAudio, role }) {
  if (!targetV3) {
    for (const key of ["gpt_ckpt", "sovits_pth"]) {
      if (body[key] != null && body[key] !== "") {
        const n = normalizeModelPath(body[key], { allowExternal: allowExternalModels });
        if (!n.ok) return { ok: false, error: `${key}: ${n.error}`, code: n.code, field: key };
        body[key] = n.value;
      }
    }
    // 按位名钉的权重与那两个存量字段同语义：字符串规整，不对象化。
    if (isPlainObject(body.weights)) {
      for (const [k, v] of Object.entries(body.weights)) {
        if (v == null || v === "") continue;
        const n = normalizeModelPath(v, { allowExternal: allowExternalModels });
        if (!n.ok) return { ok: false, error: `weights.${k}: ${n.error}`, code: n.code, field: `weights.${k}` };
        body.weights[k] = n.value;
      }
    }
    return { ok: true };
  }
  const model = { field: "model", allowExternalModels, allowExternalAudio };
  const audio = { field: "audio", allowExternalModels, allowExternalAudio };
  if (role) {
    if (typeof body.reference_audio === "string") {
      body.reference_audio = importCustomRefToAsset(body.reference_audio, role);
    }
    if (body.params && Array.isArray(body.params.aux_ref_audio_paths)) {
      body.params.aux_ref_audio_paths = body.params.aux_ref_audio_paths
        .map((p) => (typeof p === "string" ? importCustomRefToAsset(p, role) : p));
    }
  }
  for (const [key, opts] of [["gpt_ckpt", model], ["sovits_pth", model], ["reference_audio", audio]]) {
    if (body[key] != null && body[key] !== "") {
      const c = pathResolver.classifyManagedPath(body[key], opts);
      if (!c.ok) return { ok: false, error: `${key}: ${c.error}`, code: c.code, field: key };
      body[key] = c.value;
    }
  }
  // 每一位都是模型位，一律用 model 权限：音频权限不参与，反之亦然。
  // 错误里的 field 带上位名，调用方才知道是哪一位被拒。
  if (isPlainObject(body.weights)) {
    for (const [k, v] of Object.entries(body.weights)) {
      if (v == null || v === "") continue;
      const c = pathResolver.classifyManagedPath(v, model);
      if (!c.ok) return { ok: false, error: `weights.${k}: ${c.error}`, code: c.code, field: `weights.${k}` };
      body.weights[k] = c.value;
    }
  }
  const aux = body.params && Array.isArray(body.params.aux_ref_audio_paths)
    ? body.params.aux_ref_audio_paths : null;
  if (aux) {
    const out = [];
    for (const p of aux) {
      if (p == null || p === "") continue;
      const c = pathResolver.classifyManagedPath(p, audio);
      if (!c.ok) return { ok: false, error: `aux_ref_audio_paths: ${c.error}`, code: c.code, field: "aux_ref_audio_paths" };
      out.push(c.value);
    }
    body.params.aux_ref_audio_paths = out;
  }
  return { ok: true };
}

module.exports = { classifyRecipeManagedFields };
