# Reusable applause avatar

`server/applause-avatar.mjs` generates a single optional six-second silent clip for the start of an annual review. It is not called during ordinary conversation. `prepareApplause({submit:false})` obtains a quote; `submit:true` performs at most one paid submission guarded by a durable receipt and a maximum US$2 estimate.

The selected model is `seedance-2-fast` with a requested 480p output. The downloaded original is kept locally; the serving copy is converted to 360 pixels wide, H.264/yuv420p/faststart, without audio. It is generic prerecorded movement, not lip synchronization or a live avatar stream.

Private files live under `.data/avatar/applause*` and are excluded from Git. The API key is read from the existing external configuration by the caller. `AVATAR_PHOTO_RECEIPT` points to an existing uploaded-photo receipt; the source photo is not uploaded again.

Suggested integration: play `/api/avatar-idle.mp4?expression=applause` once at an annual-overview opening, then return to idle/talking state. Do not loop applause or trigger it for every reply. A missing/failed clip should retain the idle avatar.

Verification: request/estimate guard tests, media probe, complete decode, and sampled visual review. Real video-generation output can still contain hand artifacts; visual review does not establish perfect anatomy.

## Local verification result

One paid generation completed in about 178 seconds. Estimate US$0.3261; final captured charge US$0.33. Requested 480p; serving file is 360×484, 6.041667 seconds, 411,869 bytes, H.264, no audio stream. Full decode passed. Six sampled frames show hands entering the lower frame, clapping, a small smile, and a return to the neutral pose. No regeneration was submitted.
