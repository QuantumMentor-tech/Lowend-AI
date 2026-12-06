# Troubleshooting

| Symptom | Likely cause | Fix |
| --- | --- | --- |
| Local mode disabled | No supported NVIDIA GPU / driver | Setup Center → Detect again; install a current NVIDIA driver; otherwise use CPU or Cloud |
| “Engine did not become healthy” | ComfyUI/Ollama missing or slow | Open Components and models or Setup Center; check the engine log; press Repair |
| Model download 404 | Moved/broken catalog link | Report broken link (copies id + URL); update the remote catalog |
| Checksum mismatch | Corrupt/partial file | Official hash: re-download. Third-party: verify manually; Model Doctor can quarantine |
| No internet | Cloud call or HF download | Local models/FFmpeg still work; reconnect or use local providers |
| Low disk | Cache/models volume full | Storage → Clean cache, move data root, or remove unused models |
| No audio in output | Voice render skipped/failed | Voice Studio → Render narration; check provider key/engine |
| Captions missing | No word timings | Configure whisper.cpp in Voice Studio, then Export captions |
| Worker stuck | Process killed/engine crash | Setup Center → Repair; relaunch resumes the persisted queue |
| API key rejected | Wrong provider/key/format | Cloud accounts → exact format hint; Connect runs a real cheap check |
| App won’t start after update | Fuse/ASAR integrity or signing issue | Use the signed installer; create an error report from Setup Center |
| Need to report a bug | Logs contain context | Setup Center → Create error report (redacted zip) |
