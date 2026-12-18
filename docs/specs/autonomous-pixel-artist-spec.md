# Autonomous Pixel Artist — Product Specification

Status: Draft for approval · 2026-12-18

## 1. What this is

A personal, browser-based studio where an AI artist paints original pictures by manipulating pixels. The user gives a natural-language prompt; the artist interprets it, forms its own concept, and paints over many rounds — choosing colors, building a scene, experimenting with techniques, changing its mind, and deciding for itself when the piece is done. The user watches the whole process: the canvas evolving, the artist's thoughts typed out, the palette it chose, every brush decision, and a filmstrip of how the piece looked along the way.

Over many pieces the artist keeps a memory of its own work, so it can develop habits, preferences, and signature techniques of its own — and push against them.

**Core principle:** the AI makes artistic decisions; the painting engine carries them out. The AI never calculates pixels and never calls an image-generation model.

## 2. Who it's for

One person — the owner — running it locally in their own browser with their own AI API key. There are no accounts, no sharing, no hosting, and no other users. Polish goes into the painting and the watching experience, not into onboarding.

## 3. Goals

1. **Autonomy.** The artist forms its own interpretation and direction, makes unexpected choices, and decides when it is finished. The user does not steer mid-painting.
2. **Legible art.** A viewer should be able to understand what a finished piece depicts and where it is going. Surreal, stylized, and strange are welcome; pure abstraction is not. The artist builds a readable scene and then gives it character. Prompts may ask for specific subjects (a creature, a building, a figure) as well as scenes and landscapes.
3. **Painterly look.** Pieces look like paintings made on a pixel grid, not like retro pixel art: soft edges, blended color, glow, haze, gradients. Forms and subjects are never rendered as hard-edged, jagged, or blocky shapes. Upscaled exports stay smooth.
4. **Watchable process.** Watching the artist work is half the product: its reasoning, palette, decisions, mistakes, and changes of direction are visible as they happen.
5. **A developing artistic identity.** The artist remembers past pieces and develops its own style over time.
6. **Light on the machine.** Runs comfortably on an ordinary computer's CPU with no dedicated GPU. Slow is fine: a piece taking one to several minutes is expected.
7. **Light on tokens.** Each piece uses as few AI tokens as reasonably possible; the user can see what each piece cost.

## 4. Non-goals

- Multi-user use, accounts, cloud storage, sharing, or a hosted deployment.
- Real-time or instant generation.
- Mid-painting interaction (steering, nudging, approving steps). The only control during painting is Stop.
- User ratings or feedback on pieces. Whether a piece succeeded is the artist's judgment.
- Exact replay of a past piece.
- Retro pixel-art aesthetics (hard pixel edges, dithering, blocky upscaling).

## 5. Anti-goals (would count as failure even if it "works")

- Output is abstract noise or texture with no readable subject.
- Pieces feel templated: the same composition recipe with different colors each time.
- The artist's "thoughts" are filler that don't relate to what actually happens on the canvas.
- Any use of diffusion models or image-generation APIs to produce the picture.
- The interface freezes or stutters while a piece is painting.
- Token usage balloons (long rambling reasoning, sending large images every round).

## 6. How a piece comes to life

### 6.1 Starting a piece

The user writes a prompt, optionally adjusts the generation settings (§8), and presses Paint. A random seed is chosen unless the user supplies one.

### 6.2 The five stages

The artist works through five stages. Each stage may contain as many painting rounds as the artist wants, within the overall budget.

| Stage | What the artist is doing |
|---|---|
| **Interpret** | Reads the prompt and its own memory, forms a concept, chooses a palette, states its intent. |
| **Compose** | Establishes the readable structure of the scene: ground, sky, horizon, main forms, light, depth. |
| **Experiment** | Tries textures, patterns, distortions, unexpected combinations. |
| **Evolve** | Mutates, reworks, and pushes regions; may abandon what isn't working. |
| **Refine** | Finds what's working and strengthens it; simplifies what's muddy; decides it's finished. |

The artist announces which stage it's in. Stages normally go forward, but the artist may step back (e.g. from Refine to Experiment) when its judgment says so; the interface shows this honestly rather than hiding it. The artist may also skip ahead.

### 6.3 What the artist can do to the canvas

The artist acts through a library of painting operations. Each operation is something the artist chooses, places, and tunes (where, how strongly, with which colors) — never a fixed template.

The library has two families:

- **Structure operations** — build a readable scene: terrain and horizon layers, sky and light gradients, silhouettes, organic forms (stalks, branches, blobs, coral-like growths), layering for depth, atmospheric haze, light sources and glow, simple geometric shapes, and **freeform shapes**: the artist describes an outline as a set of points on a coarse grid (e.g. the silhouette of a fox, a lighthouse, a figure) and the engine renders it as a soft-edged, painted form with the fill, shading, and edge softness the artist chooses. Describing an outline is an artistic decision, not pixel calculation; the engine does all the rendering.
- **Expression operations** — give the scene character: color shifting, blending, color mutation, noise, texture, pattern generation, pixel sorting, distortion and warping, region-specific edits, and randomized experimentation.

Operations can be applied to the whole canvas or to a region. Regions and positions are given in canvas coordinates (independent of the working canvas size), so the artist can place things precisely. The artist can use several operations per round. All operations produce soft, anti-aliased results consistent with the painterly look.

### 6.4 The artist's own techniques

Beyond the built-in library, the artist can invent **named techniques**: a recipe that combines existing operations under a name of its choosing (e.g. "ember bloom"). Techniques it invents are saved to its memory and can be reused, refined, or retired in later pieces. This is how a recognizable style emerges over time. The user can browse the artist's technique collection.

### 6.5 Seeing its own work

The artist periodically looks at the canvas itself to judge what it has made. To save tokens it does not look every round; between looks it receives a short written summary of the canvas (color balance, busy and empty areas, and similar). It can also ask to look when it wants to.

### 6.6 Judgment, failure, and finishing

- At each stage the artist assesses its work. Its primary question is whether a viewer would understand the piece; then whether it's interesting, repetitive, muddy, or working.
- If it decides a direction is failing, it may paint over, rework, or start the canvas fresh, within its budget.
- It decides when the piece is finished. If it reaches the round budget first, it gets one final round to wrap up.
- On finishing it gives an honest **verdict** on its own piece (a self-rating from success to failure, with a short reason). The verdict is shown with the piece and feeds its memory.

### 6.7 Stopping

A Stop button is always available. It ends the piece immediately and keeps the canvas as it is; the piece is saved and marked as stopped by the user, with no verdict.

### 6.8 Errors

If the AI service fails, the key is invalid, or the network drops, painting pauses with a clear explanation. The user can retry or end the piece; the canvas so far is kept. Malformed decisions from the AI are skipped and noted in the journal rather than crashing the piece.

## 7. The studio view (while painting)

Layout chosen: canvas on the left, a single running **artist's journal** on the right, a **filmstrip** along the bottom, and a progress meter at the top.

```text
┌──────────────────────────────────────────────────────────────┐
│ Interpret ▸ Compose ▸ [Experiment] ▸ Evolve ▸ Refine  · step 14 · $0.09 · [Stop] │
├───────────────────────────────┬──────────────────────────────┤
│                               │ Artist's journal             │
│                               │ "Deep blues, glowing pinks…   │
│          CANVAS               │  pink should come from inside│
│                               │  things."                    │
│                               │ ■■■■ palette chosen          │
│                               │ ┃ gradient · whole · 0.9     │
│                               │ ▣ snapshot 2                 │
│                               │ "Too smooth. Dreams aren't…" │
│                               │ ┃ noise · whole · 0.3        │
│                               │ "The lower third feels heavy▍│
├───────────────────────────────┴──────────────────────────────┤
│ [step 5] [step 10] [now]                       filmstrip     │
└──────────────────────────────────────────────────────────────┘
```

- **Canvas** updates as each operation lands, so the user sees the picture change.
- **Journal** is one chronological feed. The artist's thoughts type out live and stay short (a sentence or two). Palette choices appear as color swatches when chosen or changed. Each operation appears as a small card under the thought that motivated it. Stage changes, changes of direction, fresh starts, and skipped malformed decisions are marked in the feed. Snapshot markers appear where the filmstrip captured a frame.
- **Filmstrip** gains a frame every few rounds (default every 5, adjustable) and at significant moments such as a change of direction or a fresh start. Clicking a frame shows it larger.
- **Progress meter** shows the five stages, highlights the current one, and moves per stage. It visibly steps back if the artist returns to an earlier stage, and fills completely when the artist declares the piece finished (with its reason).
- **Header** shows the current round number and the running token cost in dollars.

The interface stays responsive throughout; painting happens in the background.

## 8. Generation settings

Set before starting a piece; sensible defaults so the user can just type a prompt and go.

| Setting | Default | Notes |
|---|---|---|
| Round budget | ~30 rounds | Upper limit; the artist may finish earlier. Roughly 1–3 minutes. |
| Working canvas size | 256 × 256 | 512 × 512 optional. |
| Export size | 1024 × 1024 | Final image is scaled up from the working canvas. |
| Snapshot interval | every 5 rounds | Plus automatic snapshots at significant moments. |
| Seed | random | Can be entered manually to rerun from the same starting point. |
| AI model | a capable vision model by default | Selectable among supported models. |

Defaults are starting points to be tuned once real performance and cost are measured.

## 9. Gallery

Every piece — finished or stopped — is saved locally in the browser. The gallery shows thumbnails; opening a piece shows:

- the final image,
- the prompt, seed, and settings,
- the artist's verdict and its reason (or "stopped by user"),
- the full journal and filmstrip, so the user can read how it came together,
- the token cost.

From a piece the user can **export** the image (PNG, at export size), **rerun** it (same prompt, seed, settings, and the artist memory as it was then — producing a sibling, not a copy, since the AI may choose differently), or **delete** it.

## 10. The artist's memory

- There is one artist with one ongoing memory, stored locally.
- After each finished piece the artist writes a short reflection: what it tried, what it liked or rejected, habits it noticed in itself, what it wants to try next.
- Before each new piece the artist reads a condensed memory: recurring preferences, techniques it's tired of, directions it wants to explore, its named techniques.
- The memory has a hard size limit and is periodically rewritten in condensed form rather than growing forever.
- The user can **read** the memory and **reset** it (wiping the artist back to a blank slate). The user cannot edit it; it is the artist's own.
- Each saved piece records the memory as it was when that piece began, so reruns start from the same place.
- Reruns are side experiments: they start from the old memory and do **not** write reflections or technique changes back into the artist's current memory. Only new pieces (not reruns) shape the artist's ongoing memory.

## 11. Setup and settings

- On first launch the user is asked for their AI API key. It is stored only in this browser on this machine and is sent only to the AI provider.
- The user can change or clear the key at any time.
- Running costs are shown per piece; there is no hard spending cap in the first version.

## 12. Efficiency requirements

**Machine:**
- Works on an ordinary CPU; no dedicated GPU required; no GPU-specific features used.
- Painting runs in the background so the interface never freezes.
- Works on a small canvas and scales up for export.
- Memory use stays modest even with a full gallery.

**Tokens:**
- The artist plans several operations per AI call rather than one.
- The artist looks at a small image of the canvas only periodically or on request; otherwise it gets a short written summary.
- Fixed instructions, the operation catalog, and memory are sent in a way that the AI provider can reuse cheaply across calls.
- Thoughts are short by design.
- Memory is capped and condensed.

## 13. Reproducibility

The same prompt, seed, settings, and starting memory reproduce the same random variation inside every operation. Because the AI may choose differently on a rerun, a rerun produces a sibling of the original rather than an exact copy. Exact replay is a non-goal.

## 14. Approaches considered

How the artist controls the canvas:

| Approach | Trade-off |
|---|---|
| **A. Fixed operation library** — artist picks and tunes built-in operations. | Cheap, safe, testable; freedom limited to the built-in set; style can't grow beyond it. |
| **B. Artist writes its own drawing code** each round. | Maximum freedom; 5–10× more tokens per round, broken code wastes rounds, harder to keep light and safe. |
| **C. Fixed library + artist-invented named techniques** — chosen. | Keeps A's efficiency and safety, and lets the artist build a personal repertoire across pieces, which is what makes style development real. New *primitive* abilities still require adding operations to the library. |

Chosen: **C**, for real style development within the CPU and token limits.

## 15. Decisions log

Decided by the owner: personal local tool with own API key; journal-style studio view with filmstrip; watch-only (Stop is the only control); five-stage progress; artist memory across pieces; token efficiency as a hard requirement; legible (non-abstract) art; failure judged by the artist, not the user; approach C; painterly look; specific subjects supported via freeform shapes, never hard-edged.

Proposed by the builder (owner may override): Claude as default AI; ~30-round default budget; snapshot every 5 rounds; cost displayed but no cap in v1; artist may step back through stages; memory is read/reset-only for the user; reruns don't write to memory; no p5.js (painting runs in a background worker, where p5.js can't).

## 16. Essential vs. future

**Essential (first version):**
- Prompt → autonomous multi-round painting through the five stages.
- Structure and expression operation library (including soft-edged freeform shapes), applied to regions or the whole canvas, all with a painterly look.
- Named techniques invented, saved, and reused by the artist.
- Periodic self-viewing plus written canvas summaries.
- Studio view: canvas, live journal with thoughts / palette / operation cards, filmstrip, stage progress meter, round count, cost, Stop.
- Self-verdict at the end; ability to rework or start fresh mid-piece.
- Persistent artist memory with reflection, condensation, read, and reset.
- Gallery with detail view, export, rerun, delete.
- Generation settings (§8) and API key setup.
- Error handling that pauses rather than loses work.
- Background painting; responsive UI; CPU-only.

**Future (not in the first version):**
- Spending cap per piece or per month.
- Rewind or branch from a filmstrip frame.
- Multiple artists with separate memories and personalities.
- Exact replay of a past piece.
- Animated export (e.g. a timelapse video of the filmstrip).
- Larger working canvases beyond 512 × 512.
- Additional AI providers.
- Artist-proposed new primitive operations for the owner to add.
