// Mantice | Copyright © 2026 Matteo Bassi (bassimat) | Bassimat Software License
// https://github.com/bassimatte/mantice/blob/main/LICENSE

// Preserve the original exception and annotate only the innermost known stage.
export function audioFailure(error, stage) {
  const failure = new Error("Audio preparation failed", {cause:error});
  failure.name = error?.name || "Error";
  failure.audioStage = error?.audioStage || stage;
  return failure;
}

export async function decodeSample(decoder, bytes, source) {
  try {
    return await decoder.decodeAudioData(bytes);
  } catch (error) {
    // decodeAudioData consumes its input. Fetch independent PCM only for
    // bundled assets, never for a user file or an aborted operation.
    if (!["EncodingError","NotSupportedError"].includes(error.name) ||
        !/^[a-z0-9_-]+\.ogg$/i.test(source)) throw audioFailure(error, "sample_decode");
  }
  let pcm;
  try {
    const response = await fetch(new URL("./pcm/" + source + ".wav", import.meta.url));
    if (!response.ok) throw Error("PCM unavailable");
    pcm = await response.arrayBuffer();
  } catch (error) { throw audioFailure(error, "pcm_fetch"); }
  try {
    return await decoder.decodeAudioData(pcm);
  } catch (error) { throw audioFailure(error, "pcm_decode"); }
}
