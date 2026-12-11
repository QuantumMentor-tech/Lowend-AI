# Lowend AI Video user guide

The in-app **How to use** page is the searchable primary guide. This file is the offline companion.

## Five-step quick start

1. **Add your keys** — Settings → API Keys, or leave them out for local-only work.
2. **Write or paste a script** — New video, then the script box.
3. **Check the storyboard** — Build storyboard; edit scenes, cast, places and captions.
4. **Render** — Voice Studio → Render narration, then Build → check the pre-flight list and choose a
   build mode.
5. **Export** — Open folder for the MP4/SRT; export Shorts, FCPXML, Premiere XML or EDL when needed.

## Guide topics

Install, First video, Script format, Video types, Voice, Look, Cast, Places, Storyboard, Music and
sound, Build, Timeline, Output, Seasons, Cloud accounts, Costs, Setup Center, Settings,
Troubleshooting, FAQ. Use the search box on the in-app page.

## Storyboard

Every scene shows its narration, dialogue, cast, place, picture prompt and shot. Use **Preview first**
to try the look, and edit scenes in place: reorder, split, merge, delete, or rewrite narration. A
scene accepted as a **placeholder** is skipped during the build and replaced with a neutral still, so
one stubborn scene never blocks the film. **Auto Director** adds a shot list; per-scene source
overrides choose stock, AI or local ComfyUI for that scene only. The storyboard stays in sync with
the script, and **Send back to script** writes edits back to the text.

## Music and sound

Plan one music bed per chapter and place sound effects at exact times. Set each bed's volume, fade
in/out, loop mode, ducking under the voice, and a loudness target. The 30-second preview renders the
same fades, ducking and normalisation the final MP4 uses, so what you hear is what you get. Music can
come from your own files (copied into the library with an optional licence sidecar), the built-in
library, a local model, or a connected cloud provider.

## Build

The Build stage starts with a pre-flight list: script, voice engine, pictures (or auto-fill), models
and keys for the chosen sources, free disk space, and a time and cost range that includes retries.
Fix any red row from the same screen, then pick a mode:

- **Preview first** — voice plus the first three scenes, for checking the look.
- **Full build** — every scene, captions, music and the final MP4.
- **Rebuild changed** — reuse cached work and only redo scenes whose input changed.

Set an optional **spend cap** and override the output format for this build if needed. While it runs
you see the six stages (Voice, Pictures & clips, Captions, Music & effects, Render, Export) with a
per-scene grid, a live log, a learned ETA, and Pause / Resume / Stop. You can keep using the app or
close it and reopen later; a paused or interrupted build offers to resume. Per-scene errors do not
stop the build: retry, switch the provider, or accept a placeholder. The result plays in the app and
the history list compares actual spend with the estimate.

## Studio mode

Studio turns the single-video workspace into a titled, resumable project. Choose Film/Movie (seasons
and parts), Series/Drama (seasons and episodes per season), Short/Micro-drama, or Standalone. Studio
creates a folder named after your title with Basic_Data, Images_and_Consistency (Characters, Places,
Buildings, Objects, Tools, Scenes), Novel, Audio, Voices, Script and Video. Each of the eight parts
(Script, Cast, Places, Storyboard, Voice, Look, Music, Build) can be approved; approvals record who
and when, and editing an approved part marks the later parts stale. The Title library shows progress
like "S1 E3 of 10", the last stage and Resume. The continuity ledger keeps an approved Story Bible and
per-episode summaries, offers a token-budgeted context builder, and checks for contradictions. The
master DOCX in Basic_Data is regenerated whenever you approve a part.

## Free vs Pro / Cloud

- **Free/local**: local models on a supported NVIDIA GPU, local ComfyUI, Kokoro/whisper, FFmpeg.
- **Pro/Cloud**: your own OpenRouter/Google AI/Higgsfield/fal.ai/ElevenLabs keys, pay-per-use, cloud
  fallback. Privacy: only prompts/media selected for cloud work leave the machine.

## Honest expectations

The app creates stylised animation and motion from stills. Short AI video clips are used for key
moments; it does not generate continuous live-action film. Label exports as AI-generated where needed.
