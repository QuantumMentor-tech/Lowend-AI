export interface GuideTopic {
  id: string;
  titleKey: string;
  bodyKey: string;
  related: string[];
}

export const GUIDE_TOPICS: readonly GuideTopic[] = [
  { id: 'install', titleKey: 'howTo.topic.install.title', bodyKey: 'howTo.topic.install.body', related: ['setup', 'first-video', 'troubleshooting'] },
  { id: 'first-video', titleKey: 'howTo.topic.firstVideo.title', bodyKey: 'howTo.topic.firstVideo.body', related: ['script-format', 'storyboard', 'output'] },
  { id: 'script-format', titleKey: 'howTo.topic.scriptFormat.title', bodyKey: 'howTo.topic.scriptFormat.body', related: ['video-types', 'storyboard', 'cast'] },
  { id: 'video-types', titleKey: 'howTo.topic.videoTypes.title', bodyKey: 'howTo.topic.videoTypes.body', related: ['seasons', 'script-format'] },
  { id: 'voice', titleKey: 'howTo.topic.voice.title', bodyKey: 'howTo.topic.voice.body', related: ['script-format', 'music-sound'] },
  { id: 'look', titleKey: 'howTo.topic.look.title', bodyKey: 'howTo.topic.look.body', related: ['timeline', 'output'] },
  { id: 'cast', titleKey: 'howTo.topic.cast.title', bodyKey: 'howTo.topic.cast.body', related: ['places', 'storyboard'] },
  { id: 'places', titleKey: 'howTo.topic.places.title', bodyKey: 'howTo.topic.places.body', related: ['cast', 'storyboard'] },
  { id: 'storyboard', titleKey: 'howTo.topic.storyboard.title', bodyKey: 'howTo.topic.storyboard.body', related: ['timeline', 'output'] },
  { id: 'build', titleKey: 'howTo.topic.build.title', bodyKey: 'howTo.topic.build.body', related: ['output', 'storyboard', 'music-sound'] },
  { id: 'music-sound', titleKey: 'howTo.topic.music.title', bodyKey: 'howTo.topic.music.body', related: ['timeline', 'voice'] },
  { id: 'timeline', titleKey: 'howTo.topic.timeline.title', bodyKey: 'howTo.topic.timeline.body', related: ['output', 'storyboard'] },
  { id: 'output', titleKey: 'howTo.topic.output.title', bodyKey: 'howTo.topic.output.body', related: ['timeline', 'settings'] },
  { id: 'seasons', titleKey: 'howTo.topic.seasons.title', bodyKey: 'howTo.topic.seasons.body', related: ['cast', 'video-types'] },
  { id: 'studio-mode', titleKey: 'howTo.topic.studio.title', bodyKey: 'howTo.topic.studio.body', related: ['libraries', 'screening-room', 'seasons'] },
  { id: 'libraries', titleKey: 'howTo.topic.libraries.title', bodyKey: 'howTo.topic.libraries.body', related: ['studio-mode', 'cast', 'places'] },
  { id: 'screening-room', titleKey: 'howTo.topic.screening.title', bodyKey: 'howTo.topic.screening.body', related: ['studio-mode', 'timeline', 'output'] },
  { id: 'execution-tiers', titleKey: 'howTo.topic.tiers.title', bodyKey: 'howTo.topic.tiers.body', related: ['setup', 'cloud-accounts', 'troubleshooting'] },
  { id: 'cloud-accounts', titleKey: 'howTo.topic.accounts.title', bodyKey: 'howTo.topic.accounts.body', related: ['costs', 'setup'] },
  { id: 'costs', titleKey: 'howTo.topic.costs.title', bodyKey: 'howTo.topic.costs.body', related: ['cloud-accounts', 'output'] },
  { id: 'setup', titleKey: 'howTo.topic.setup.title', bodyKey: 'howTo.topic.setup.body', related: ['install', 'cloud-accounts', 'costs'] },
  { id: 'settings', titleKey: 'howTo.topic.settings.title', bodyKey: 'howTo.topic.settings.body', related: ['look', 'output', 'setup'] },
  { id: 'troubleshooting', titleKey: 'howTo.topic.troubleshooting.title', bodyKey: 'howTo.topic.troubleshooting.body', related: ['setup', 'install', 'faq'] },
  { id: 'faq', titleKey: 'howTo.topic.faq.title', bodyKey: 'howTo.topic.faq.body', related: ['troubleshooting', 'costs'] },
];

export const QUICK_START = [1, 2, 3, 4, 5].map((n) => ({
  titleKey: `howTo.step${n}.title`,
  bodyKey: `howTo.step${n}.body`,
}));
