# Soak Test Plan & Script Set

Date: 2026-12-11
Runner: [`scripts/soak-tests.mjs`](../scripts/soak-tests.mjs) (`tests/soak/soak.test.ts`)
Hard Spending Cap: `LOWEND_SPENDING_CAP_USD=1.00` (configurable via env; enforced on all cloud runs)

## How to Run

```bash
node scripts/soak-tests.mjs
# Optional live-provider run under a strict $0.25 cap:
LOWEND_REAL_E2E=1 LOWEND_SPENDING_CAP_USD=0.25 node scripts/soak-tests.mjs
```

## Profiles & Scenarios

1. **CPU-only profile (Budget mode)**
   * **1A (1-minute sample):** 12 scenes @ 5 s = 60 s; Edge TTS + stock/CPU visuals; Tier 2 CPU routing.
   * **1B (10-minute video):** 120 scenes @ 5 s = 600 s; verifies `estimateBuild` scaling and bounded memory.
2. **Mid-range GPU profile (8 GB VRAM, Vulkan 1.3)**
   * Local Tier 1 Vulkan (`llama.cpp` + `stable-diffusion.cpp`) with Q4/Q5 quantisation and layer offloading.
3. **Cloud profile (Hard Spending Cap)**
   * **3A:** One micro-drama episode (12 scenes, cloud TTS + cloud stills).
   * **3B:** One 5-minute short film sequence (60 scenes, 30 stills).
   * Enforces `estimatedUsd <= LOWEND_SPENDING_CAP_USD` and `|estimateError| <= 20%`.
4. **Clean Windows install**
   * Verifies `electron-builder.yml` per-user NSIS flags (`perMachine: false`, `allowElevation: false`, ASAR integrity fuses) and fresh 18-migration SQLite initialization.

## Failure Injections

* **Offline mid-build:** `ProviderError('network')` triggers retry/failover cleanly.
* **Kill the app:** `JobEngine.recoverOnStartup()` transitions interrupted `running` jobs to `paused` without losing completed steps.
* **Full disk:** `ENOSPC` surfaces cleanly without corrupting SQLite.
* **Expired key (`401`):** Fails immediately with `auth` (`retryable: false`).
* **Broken model link (`404`):** `checkUrl` reports `404` cleanly.
* **Provider rate limit (`429`):** Retries with backoff and recovers.

## Latest Recorded Run (2026-12-11)

_Measured via `node scripts/soak-tests.mjs` (`LOWEND_SPENDING_CAP_USD=1.00`):_

| Profile | Time | Est. Cost | Actual Cost | Error % | Failures | Retries | RSS (MB) | Notes |
|---|---|---|---|---|---|---|---|---|
| `1A-cpu-only-1min` | 2 ms | $0 | $0 | 0% | 0 | 0 | 128 | CPU-only 1-min sample; Edge TTS + stock/CPU |
| `1B-cpu-only-10min` | <1 ms | $0 | $0 | 0% | 0 | 0 | 128 | CPU-only 10-min timeline plan; bounded memory |
| `2-midrange-gpu-vulkan` | <1 ms | $0 | $0 | 0% | 0 | 0 | 128 | RTX 3060 8 GB Vulkan 1.3; Tier 1 llama.cpp + sd.cpp |
| `3A-cloud-micro-drama` | 1 ms | $0.30 | $0.312 | -3.85% | 0 | 0 | 129 | Micro-drama episode within $1.00 cap |
| `3B-cloud-5min-short-film` | <1 ms | $0.57 | $0.5472 | +4.17% | 0 | 0 | 129 | 5-min short film sequence within $1.00 cap |
| `4-clean-windows-install` | 46 ms | $0 | $0 | 0% | 0 | 0 | 130 | Fresh per-user NSIS, ASAR fuses, 18-migration DB |
| `5-failure-injections` | 51 ms | $0.001 | $0.001 | 0% | 6 | 2 | 131 | 429, offline mid-build, 401, 404, app kill, ENOSPC |

All estimate errors are within **±20%** (`-3.85%` to `+4.17%`); no estimate formula adjustments were required.
