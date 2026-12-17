# Storyboard → Film (Video Harness V2)

> Plan and architectural notes for adding a multi-shot storyboard-to-film pipeline to the existing OpenRouter AI Video Production Harness.  
> Status: Planned / Not yet built  
> Scope: V1 MVP only (out-of-scope items explicitly excluded below)  
> **Video Model Settings:** Only the most common/universal options are exposed per shot.

---

## 1. Vision

Transform the harness from a **single-shot generator** into a **shot-based production pipeline**:

1. Upload one or more storyboard files (PDF, JPEG, PNG)
2. Break them down into individual frames (one frame = one shot)
3. Organize shots as an ordered sequence (shot bars / strip)
4. Define global characters and locations that persist across the film
5. Reorder shots, replace frames, and enter per-shot prompts
6. Generate a 5–15 second video for each shot using image-to-video, with per-shot model settings
7. Version each shot (regenerate + select best take)
8. Download each generated video individually (per version)
9. Compile all selected shots into one final film

---

## 2. Data Model

### Project Hierarchy

```
Project
├── Storyboard (one or more uploaded files: PDF/JPEG/PNG)
│   └── Shot (one per extracted frame)
│       ├── referenceImage (the storyboard frame)
│       ├── prompt (per-shot text)
│       ├── videoSettings { seed, negative_prompt }
│       ├── versions[]
│       │   ├── versionId, videoPath, thumbnailPath, status, cost, settingsUsed
│       │   └── selectedVersionId
│       └── globalRefsApplied (character/location IDs used)
├── Global Characters (project-level, persist across film)
│   ├── id, name, referenceImage, description, handle (e.g. @char1)
│   └── Max recommended: 3–5
├── Global Locations (project-level, persist across film)
│   ├── id, name, referenceImage, description, handle (e.g. @loc2)
│   └── Max recommended: 3–5
└── Final Film
    └── Compile job (ordered selected version IDs + transitions)
```

### Shot Record Example

```json
{
  "shotId": "shot-001",
  "sequenceIndex": 1,
  "referenceImage": "projects/proj-1/storyboard/frames/shot-001.jpg",
  "prompt": "Slow cinematic push-in, foggy morning, @char1 walking through @loc2",
  "videoSettings": {
    "seed": 42,
    "negative_prompt": "blurry, low quality, distorted faces"
  },
  "versions": [
    {
      "versionId": "v1",
      "videoPath": "projects/proj-1/generations/shot-001/v1.mp4",
      "thumbnailPath": "projects/proj-1/generations/shot-001/v1-thumb.jpg",
      "status": "complete",
      "model": "kling-1.6-pro",
      "durationSeconds": 10,
      "aspectRatio": "16:9",
      "settingsUsed": { "seed": 42, "negative_prompt": "blurry, low quality, distorted faces" },
      "cost": 0.45
    },
    {
      "versionId": "v2",
      "videoPath": "projects/proj-1/generations/shot-001/v2.mp4",
      "thumbnailPath": "projects/proj-1/generations/shot-001/v2-thumb.jpg",
      "status": "complete",
      "model": "kling-1.6-pro",
      "durationSeconds": 10,
      "aspectRatio": "16:9",
      "settingsUsed": { "seed": 99, "negative_prompt": "blurry, low quality" },
      "cost": 0.45
    }
  ],
  "selectedVersionId": "v2",
  "status": "ready"
}
```

---

## 3. Video Model Settings (Universal Options Only)

For V1, each shot exposes only the most common and widely supported video generation parameters. These are passed to the OpenRouter `/videos` endpoint and stripped of any unsupported keys before forwarding to the underlying provider.

### Supported Per-Shot Settings

| Setting | Type | Range / Example | Purpose |
|---------|------|-----------------|---------|
| **seed** | Integer | 0 to 4,294,967,295 | Reproducibility — same seed + same inputs ≈ same output |
| **negative_prompt** | String | Free text | What to avoid in the generated video (e.g., "blurry, distorted") |
| **durationSeconds** | Integer | 5 to 15 | Length of the generated clip |
| **aspectRatio** | String | `16:9`, `9:16`, `1:1` | Output frame shape |

### Design Rules

- **Only these four settings are exposed in V1.** No temperature, top_p, cfg_scale, motion_scale, or provider-specific parameters.
- Each shot has its own `videoSettings` object, so different shots can use different seeds or negative prompts.
- If a user leaves `seed` empty, the backend sends `null` or omits it (provider picks randomly).
- Before forwarding to OpenRouter, the backend validates that only these keys are present. Any extra keys are stripped to prevent `400: unsupported parameter` errors.
- Global defaults for seed/negative_prompt can be set in project settings and inherited by all shots, but each shot can override them.

---

## 4. Step-by-Step Pipeline

### Step 1 — Upload & Breakdown
- Accept multiple files: PDF, JPEG, PNG
- **PDF**: render each page to an image frame
- **Single image with multiple panels**: V1 requires one frame per file OR user-defined grid (rows × cols). Auto grid detection is out of scope.
- Each extracted frame becomes one Shot record
- Store frames in `projects/{id}/storyboard/frames/`

### Step 2 — Global Characters & Locations
- Dedicated Cast & Locations panel in project settings
- Upload reference image + name + text handle per entity
- Auto-inject handles into every shot prompt by default (editable per shot)
- **V1 cap: 3 characters, 3 locations**

### Step 3 — Realign & Replace
- Shot bars are drag-and-drop reorderable (`sequenceIndex`)
- Replace Frame button swaps the storyboard image without losing shot position
- Replacing a frame resets shot status to "not generated"

### Step 4 — Generate Video per Shot
- Each shot bar has a Generate button
- Request includes: storyboard frame image (image-to-video), per-shot prompt + global refs, selected model, `videoSettings` (seed, negative_prompt, durationSeconds, aspectRatio)
- Routes to OpenRouter `/videos` endpoint
- Poll job status until complete
- On completion, download and store the video + auto-generate thumbnail

### Step 5 — Side-by-Side Thumbnail & Playback
- Each shot bar shows generated video thumbnail
- Click to enlarge and play (HTML5 `<video>` with controls)
- **Download button** on each completed version to save the individual MP4 file
- Status badge: Pending → Generating → Complete → Failed

### Step 6 — Versioning, Regeneration & Selection
- Regenerate creates a **new version** (never overwrite)
- Version picker per shot (v1, v2, v3…)
- Each version stores its exact `settingsUsed` for reproducibility
- Delete individual versions or clear shot
- Only the `selectedVersionId` is used in final compile

### Step 7 — Compile / Final Film
- Collect selected version file paths in sequence order
- FFmpeg concatenate into single MP4
- Optional crossfade / cut transitions
- Store as `projects/{id}/final-film.mp4`
- Record compile cost against project budget

---

## 5. Tech Stack (Build on Existing Stack)

| Layer | Existing | New / Extended |
|-------|----------|----------------|
| Runtime | Node.js + Express | Same |
| Frontend | Vanilla JS SPA | New Storyboard tab, shot strip UI, shot cards, version gallery, model settings controls per shot |
| AI Provider | OpenRouter (`/videos`, `/images`) | Same endpoints |
| Storage | Local disk (`projects/`) | New subfolders: `storyboard/`, `frames/`, `generations/`, `final-film/` |
| Image Processing | None | `sharp` or `canvas` for slicing PDFs/images |
| PDF Parsing | None | `pdf2image` or `pdf-lib` |
| Video Processing | Download only | `ffmpeg` for concatenation + thumbnails |
| Job Queue | In-memory async jobs | New `StoryboardJob`, `CompileJob` |
| Cost Tracking | `src/cost.js` | Same; track per-shot and per-compile |

---

## 6. New Modules & Functions

### Backend (`src/`)
- `src/storyboard/parser.js` — `extractFrames(file)` → array of frame images + metadata
- `src/storyboard/sheet.js` — optional numbered PDF one-sheet render
- `src/jobs/storyboard-to-film.js` — `StoryboardToFilmJob` orchestration
- `src/video/concat.js` — `concatVideos(paths[], outputPath, transition)`
- `src/storage.js` — extensions: `saveShot()`, `saveShotVersion()`, `setSelectedVersion()`, `saveGlobalCharacter()`, `saveGlobalLocation()`
- `src/openrouter.js` — ensure `/videos` accepts `videoSettings` (seed, negative_prompt) alongside image input; whitelist before forwarding
- `src/routes/video-download.js` — `GET /api/generate/video/{projectId}/{shotId}/{versionId}/download` — serve individual shot version MP4 for download

### Frontend (`src/web/public/`)
- New route/tab: `/storyboard`
- ShotStrip component — vertical/horizontal list of shot bars
- ShotCard component per bar — frame image, prompt input, video settings (seed, negative_prompt, duration, aspect ratio), global refs toggles, generate button, version selector, video thumbnail, **download button per version**
- CastPanel component — manage global characters/locations
- CompileDialog — review order, select versions, start compile, download final MP4

---

## 7. Out of Scope for V1 (Explicitly Excluded)

- Automatic grid/panel detection inside a single image (too fragile)
- Audio / music sync across shots
- Transitions other than cut or crossfade
- Cloud export / render farm (local FFmpeg is sufficient)
- More than 15 shots per film (soft cap for v1)
- Video model settings beyond seed, negative_prompt, durationSeconds, aspectRatio (no temperature, top_p, cfg_scale, etc.)

---

## 8. Recommendations for Efficient Build

1. **Add as a new tab** — Do not refactor the existing Generate tab. Reuse your job, storage, and OpenRouter infrastructure.
2. **Start simple** — One frame per uploaded image or PDF page. Manual grid slicing can wait for v2.
3. **Versioning is mandatory** — Never overwrite a shot video. Always create `v1`, `v2`, etc.
4. **Compile as background job** — FFmpeg concat can take seconds to minutes; run async with polling.
5. **Video settings per shot, not global-only** — Let each shot override seed/negative_prompt, but inherit project defaults if not set.
6. **Soft shot cap** — Limit v1 to 10–15 shots per film to control cost and complexity.
7. **Thumbnail generation** — Auto-generate a FFmpeg thumbnail at 50% duration for each completed shot video.
8. **Whitelist settings before OpenRouter call** — Never forward unknown parameters to `/videos`; strip anything outside `{ seed, negative_prompt, durationSeconds, aspectRatio }`.

---

## 9. Estimated V1 Complexity

| Component | Effort |
|-----------|--------|
| Frame extraction (PDF/image → frames) | Medium |
| Shot strip UI with drag-and-drop reorder | Medium |
| Per-shot generation + polling + video settings UI | Medium (reuse existing job pattern) |
| Versioning + selection UI | Medium |
| Global characters/locations panel | Low–Medium |
| FFmpeg compile job | Medium |
| Cost tracking integration | Low |

**Total estimate: 4–6 weeks** for a solid MVP, depending on team size.

---

## 10. File Storage Layout (V1)

```
projects/{projectId}/
├── storyboard/
│   ├── original.pdf (or original.jpg/png)
│   └── frames/
│       ├── shot-001.jpg
│       ├── shot-002.jpg
│       └── ...
├── generations/
│   ├── shot-001/
│   │   ├── v1.mp4
│   │   ├── v1-thumb.jpg
│   │   ├── v2.mp4
│   │   └── v2-thumb.jpg
│   └── ...
├── final-film.mp4
├── settings.json          ← global characters, locations, default video settings
└── metadata.json          ← shot order, prompts, version selections, costs
```

---

*End of plan. Return to this document when ready to implement Storyboard → Film.*