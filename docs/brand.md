# myselves mark

The lowercase `m` is drawn as two connected rounded arches. It uses the existing dark olive (`#242B21`) and warm ivory (`#F6F4EB`) palette. The same vector serves the header and favicon, without gradients, added symbols or third-party font dependencies.

- `public/brand.svg`: editable 64 × 64 mark, ivory rounded square, olive path.
- `public/favicon.svg`: matching browser icon.
- `public/brand.css`: 32 px desktop / 28 px mobile header placement.
- `public/index.html`: decorative mark alongside the readable `myselves` name; the link keeps its existing accessible home label.

Operate surface: preserve the conversation and compact management tabs as the primary controls. The mark is a small identity cue, not a new hero element. Existing application identity and interaction remain unchanged.

Verification: SVG parsed, no external resources or text-font dependency; vector rasterized locally at 256 px and 32 px and inspected. The header DOM hook `.wordmark` is preserved for management navigation. Browser interaction was excluded by the user, so full-window layout was not visually verified. Raster previews stay in ignored `.data/brand/`; SVGs are the shipping assets.
