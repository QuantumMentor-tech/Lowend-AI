'use strict';

const demo = document.querySelector('[data-demo]');

if (demo) {
  const scenes = [
    { title: 'Arrival', line: 'Ana checks the tide charts as the lighthouse comes into view.', shot: 'Wide coastal framing · dusk' },
    { title: 'Beacon', line: 'The beacon flickers through the sea mist. The harbour is still quiet.', shot: 'Tighter framing · hold on the lamp' },
    { title: 'Last Light', line: 'Ana watches the last light fade across the waves.', shot: 'Wide framing · darker evening grade' },
  ];
  const buttons = [...demo.querySelectorAll('[data-scene]')];
  const play = demo.querySelector('[data-play]');
  const slider = demo.querySelector('input[type="range"]');
  const stage = demo.querySelector('.demo-stage');
  const frame = demo.querySelector('[data-frame]');
  const time = demo.querySelector('[data-time]');
  const title = demo.querySelector('[data-scene-title]');
  const line = demo.querySelector('[data-scene-line]');
  const shot = demo.querySelector('[data-scene-shot]');
  const duration = Number(slider.max);
  const sceneLength = duration / scenes.length;
  let cursor = 0;
  let active = -1;
  let animation = null;
  let lastFrame = 0;

  function render() {
    slider.value = cursor;
    time.textContent = '0:' + String(Math.floor(cursor)).padStart(2, '0') + ' / 0:' + duration;
    const index = Math.min(scenes.length - 1, Math.floor(cursor / sceneLength));
    if (index === active) return;
    active = index;
    stage.dataset.shot = index;
    frame.textContent = 'Scene 0' + (index + 1) + ' / 0' + scenes.length;
    title.textContent = scenes[index].title;
    line.textContent = scenes[index].line;
    shot.textContent = scenes[index].shot;
    buttons.forEach((button, position) => button.setAttribute('aria-pressed', String(position === index)));
  }

  function stop() {
    if (animation !== null) cancelAnimationFrame(animation);
    animation = null;
    lastFrame = 0;
    play.textContent = 'Play timeline';
  }

  function tick(now) {
    if (lastFrame) cursor = Math.min(duration, cursor + (now - lastFrame) / 1000);
    lastFrame = now;
    render();
    if (cursor < duration) animation = requestAnimationFrame(tick);
    else stop();
  }

  play.hidden = false;
  slider.disabled = false;
  play.addEventListener('click', () => {
    if (animation !== null) { stop(); return; }
    if (cursor >= duration) { cursor = 0; render(); }
    play.textContent = 'Pause timeline';
    animation = requestAnimationFrame(tick);
  });
  buttons.forEach((button, index) => {
    button.disabled = false;
    button.addEventListener('click', () => { stop(); cursor = index * sceneLength; render(); });
  });
  slider.addEventListener('input', () => { stop(); cursor = Number(slider.value); render(); });
  document.addEventListener('visibilitychange', () => { if (document.hidden) stop(); });
  render();
}

if ('IntersectionObserver' in window) {
  const observer = new IntersectionObserver((entries) => {
    for (const entry of entries) {
      if (!entry.isIntersecting) continue;
      entry.target.classList.add('is-visible');
      observer.unobserve(entry.target);
    }
  }, { threshold: 0.15 });
  document.querySelectorAll('.reveal').forEach((element) => observer.observe(element));
}

const workflow = document.querySelector('.workflow-steps');

if (workflow) {
  const tabs = [...workflow.querySelectorAll('[data-workflow]')];
  const panels = tabs.map((tab) => document.getElementById('panel-' + tab.dataset.workflow));

  if (tabs.length && panels.every(Boolean)) {
    workflow.setAttribute('role', 'tablist');
    workflow.classList.add('is-ready');

    function selectTab(index, focus = false) {
      tabs.forEach((tab, position) => {
        const active = position === index;
        tab.setAttribute('aria-selected', String(active));
        tab.tabIndex = active ? 0 : -1;
        panels[position].hidden = !active;
        panels[position].toggleAttribute('data-active', active);
      });
      if (focus) tabs[index].focus();
    }

    tabs.forEach((tab, index) => {
      tab.setAttribute('role', 'tab');
      tab.setAttribute('aria-controls', panels[index].id);
      panels[index].setAttribute('role', 'tabpanel');
      panels[index].setAttribute('aria-labelledby', tab.id);
      panels[index].tabIndex = 0;

      tab.addEventListener('click', () => selectTab(index));
      tab.addEventListener('keydown', (event) => {
        let next;
        if (event.key === 'ArrowRight') next = (index + 1) % tabs.length;
        else if (event.key === 'ArrowLeft') next = (index + tabs.length - 1) % tabs.length;
        else if (event.key === 'Home') next = 0;
        else if (event.key === 'End') next = tabs.length - 1;
        else return;
        event.preventDefault();
        selectTab(next, true);
      });
    });

    selectTab(Math.max(0, tabs.findIndex((tab) => tab.dataset.workflow === 'storyboard')));
  }
}

const release = window.lowendRelease;
const installer = document.getElementById('installer-link');
const releaseStatus = document.getElementById('release-status');
const releaseNote = document.getElementById('release-note');

if (release?.downloadUrl && installer && releaseStatus) {
  let url;
  try {
    url = new URL(release.downloadUrl, document.baseURI);
  } catch {
    // Keep the unavailable message when the release URL is invalid.
  }
  const loopbackPreview = url?.origin === location.origin &&
    location.protocol === 'http:' && ['127.0.0.1', 'localhost'].includes(location.hostname);

  if (url && (url.protocol === 'https:' || loopbackPreview)) {
    installer.href = url.href;
    if (url.origin === window.location.origin) installer.download = '';
    installer.hidden = false;
    if (release.previewOnly) installer.firstChild.textContent = 'Download test installer ';
    releaseStatus.textContent = release.version ? 'Version ' + release.version : '';
    releaseStatus.hidden = !release.version;
    if (releaseNote && release.description) {
      releaseNote.textContent = release.description;
      releaseNote.hidden = false;
    }
  }
}
