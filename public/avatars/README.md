# PathLab line avatars

These are legacy assets. Current experience cards and the group-chat demo use the clay Kanshan illustrations in [`../pathlab/group-chat/avatars`](../pathlab/group-chat/avatars). Stored collections with legacy paths can still be read.

These are fictional decorative illustrations, not portraits of the people whose stories appear in the app. The gallery labels them as illustrations. Source authors are credited separately in the experience detail.

The three transparent PNG assets were generated with the built-in image generation tool and selected during the November 17, 2026 design discussion. A fourth, code-authored SVG provided a neutral fallback. The original UI used the optional saved gender hint and registered source ref to select an illustration. All four are included in the public-shell offline cache.

- `line-glasses.png`: short hair and round glasses; one male presentation variant.
- `line-waves.png`: short wavy hair; another male presentation variant.
- `line-bob.png`: a simple bob silhouette; the female presentation variant.
- `line-neutral.svg`: minimal neutral line portrait, used for unknown or missing gender. Authored directly as SVG, without a generation request.

These are presentation choices, not claims that hairstyles determine gender. The backend model should use reliable source context for the optional hint and leave it unknown when unclear. Reading nicknames are generated separately and do not determine the portrait.

Final generation/edit prompt (applied to three fictional portrait variants):

> Edit the provided fictional avatar into an extremely minimal monoline line-art avatar for a small person card. Preserve only its recognizable hairstyle, glasses if present, and basic head direction. Pure editorial pen line drawing, ONE uniform fine stroke color (muted very dark sage), clear simple continuous curves, hollow shapes, tiny dot eyes, a tiny nose curve and one small friendly mouth curve. Only head and a minimal neck/shoulder outline, no clothing details. Hair must be suggested by just a few open contour lines, NOT a solid filled silhouette. No skin color, no colored regions, no fill except tiny eye dots, no shading, no gradients, no texture, no hatching, no embellishments, no words, no frame, no circle behind the head. Maximum simplicity, like a refined hand-drawn user icon made with a few confident pen strokes, legible at 64px. Center in a square with generous padding, authentic transparent background.
