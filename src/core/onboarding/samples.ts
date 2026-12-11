export type SampleMode = 'local' | 'cloud' | 'studio';

export interface SampleProjectTemplate {
  id: string;
  mode: SampleMode;
  title: string;
  durationLabel: string;
  estimatedCloudUsd: string;
  description: string;
  script: string;
  visualStyle: string;
}

export const SAMPLE_PROJECTS: readonly SampleProjectTemplate[] = [
  {
    id: 'sample-local-budget',
    mode: 'local',
    title: '1-Minute Solar Microgrid Explainer (Local / Free)',
    durationLabel: '1 min · 4 scenes',
    estimatedCloudUsd: '$0.00 (100% local)',
    description: 'Uses local CPU/Vulkan image generation + Edge TTS narration with zero API spend.',
    visualStyle: 'Clean editorial documentary',
    script: [
      'Scene 1: A sunlit rooftop covered in solar panels overlooking a quiet town at dawn.',
      'Narrator: Clean energy no longer requires a massive power plant miles away.',
      'Scene 2: A compact battery wall glowing softly inside a home garage.',
      'Narrator: Modern microgrids store daytime sunlight and share power across the block.',
      'Scene 3: Evening streetlights flickering on while neighbors walk beneath warm porch lamps.',
      'Narrator: When storms hit the main grid, local neighborhoods stay bright and connected.',
      'Scene 4: Wide aerial view of a green community powered by connected rooftops.',
      'Narrator: Small, resilient systems—built for everyday life.',
    ].join('\n'),
  },
  {
    id: 'sample-cloud-cinematic',
    mode: 'cloud',
    title: 'Midnight Train to Kyoto (Cloud Cinematic)',
    durationLabel: '1 min · 4 scenes',
    estimatedCloudUsd: '$0.45 – $1.10',
    description: 'Uses cloud keyframes and video generation with atmospheric voiceover.',
    visualStyle: 'Cinematic 35mm neon rain',
    script: [
      'Scene 1: Rain-slicked train platform at night, neon kanji reflecting in puddles.',
      'Narrator: The last train leaves at 11:58, whether you are ready or not.',
      'Scene 2: Close-up of a brass pocket watch ticking inside a wool coat.',
      'Narrator: Every second carried a message she never sent.',
      'Scene 3: Warm amber train window passing blurred city lights.',
      'Narrator: By sunrise, the miles between them would finally have an answer.',
      'Scene 4: Quiet mountain station shrouded in morning mist as the doors slide open.',
      'Narrator: Some journeys only begin when you step off.',
    ].join('\n'),
  },
  {
    id: 'sample-director-drama',
    mode: 'studio',
    title: 'The Watchmaker’s Apprentice (Director Studio)',
    durationLabel: '1 min · 3 scenes',
    estimatedCloudUsd: '$0.30 – $0.85',
    description: 'Uses @tag consistency characters, camera angle presets, and 2-frame scene breakdown.',
    visualStyle: 'Warm painterly drama',
    script: [
      'Scene 1: @master_lin adjusts a brass gear in @clock_shop under a warm desk lamp.',
      '@master_lin (calm): Precision is patience you can hold in your hands.',
      'Scene 2: @apprentice_mei leans over @pocket_watch, holding @brass_loupe.',
      '@apprentice_mei (curious): Why does this spring tick backwards at midnight?',
      'Scene 3: Both look up as @clock_shop chimes twelve, golden dust drifting in the beam.',
      '@master_lin (whispering): Because it measures what you are about to remember.',
    ].join('\n'),
  },
];

export function getSampleProject(id: string): SampleProjectTemplate | undefined {
  return SAMPLE_PROJECTS.find((s) => s.id === id);
}
