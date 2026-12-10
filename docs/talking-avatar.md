# Reusable talking portrait

`server/talking-avatar.mjs` prepares one silent, generic conversational loop. It uses the existing uploaded portrait and preserves the existing idle/smile/serious files. It is never invoked per chat turn and does not run when imported.

The requested motion is relaxed eye contact, natural mouth/jaw movement while speaking, brief pauses, and minimal nodding. This is **not lip synchronization to generated Qwen speech**. Play it only while speech is playing, then return to the idle asset.

The generation request uses Seedance 2 Fast, six seconds, `480p`, with the same first/end reference image. The estimate must be at most $1 before the single paid submission. A durable receipt prevents automatic resubmission. Provider resolution labels need not match the exact delivered pixel height; the original is retained and the app copy is converted to 360-pixel width, proportional even height, H.264/yuv420p, fast-start MP4 without audio.

Private outputs under ignored `.data/avatar/`:

- `talking-receipt.json`: existing job and idempotency record
- `talking-source.mp4`: original provider result
- `talking.mp4`: app-ready loop
- `talking-verification.json`: dimensions, duration, codec checks and cost metadata
- `talking-manifest.json`: ready state; idle fallback if unavailable

Generation submitted once at an estimate of $0.3261. Validation status is recorded in the private verification file on completion. A missing clip should fall back to the existing idle video.

Completed verification: 6.041667 seconds, app file 360×484, 296,410 bytes, silent H.264. Provider original is 560×752. Full video decoding passed. A 12-frame contact sheet shows repeated natural mouth opening/closing with a nearly still head and closed-mouth sampled endpoints. This supports generic talking motion, not exact phoneme alignment or a perceptually perfect loop. Final captured cost was $0.33; one generation, no regeneration.
