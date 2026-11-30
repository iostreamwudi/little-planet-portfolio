/**
 * Portfolio panel, About Me profile modal, Plan A+C spatial onboarding guides,
 * landmark index drawer, outfit pill, loading progress, and toast UI controller.
 * All copy & links come strictly from SITE_CONFIG.
 */
export class PortfolioUI {
  constructor(config, callbacks = {}) {
    this.config = config;
    this.callbacks = callbacks;
    this.activeLandmark = null;
    this.toastTimer = null;

    // Progressive onboarding state (Plan 1 Orbital Guide + Plan A/C)
    this.guideState = {
      stripVisible: false,
      bubbleVisible: false,
      cueVisible: false,
      completed: new Set(),
      visitedLandmarks: new Set(),
      bubbleTimer: null,
      autoHideTimer: null,
    };

    this.els = {
      loadingOverlay: document.getElementById('loading-overlay'),
      loadingTitle: document.getElementById('loading-title'),
      loadingStatus: document.getElementById('loading-status'),
      loadingBarFill: document.getElementById('loading-bar-fill'),
      loadingError: document.getElementById('loading-error'),

      orbitalGuide: document.getElementById('orbital-guide'),
      btnToggleOrbital: document.getElementById('btn-toggle-orbital'),
      orbitalProgressLabel: document.getElementById('orbital-progress-label'),
      orbitalProgressDots: document.getElementById('orbital-progress-dots'),
      btnWanderNext: document.getElementById('btn-wander-next'),
      btnProfileExploreLabel: document.getElementById('btn-profile-explore-label'),

      heroBackdrop: document.getElementById('hero-backdrop'),
      heroBackdropText: document.getElementById('hero-backdrop-text'),
      hudTop: document.getElementById('hud-top'),
      brandEyebrowText: document.getElementById('brand-eyebrow-text'),
      profileMiniAvatar: document.getElementById('profile-mini-avatar'),
      btnProfile: document.getElementById('btn-profile'),

      avatarBubble: document.getElementById('avatar-bubble'),
      avatarBubbleText: document.getElementById('avatar-bubble-text'),
      landmarkCue: document.getElementById('landmark-cue'),
      landmarkCueText: document.getElementById('landmark-cue-text'),
      guideStrip: document.getElementById('guide-strip'),
      btnDismissGuide: document.getElementById('btn-dismiss-guide'),
      btnGuide: document.getElementById('btn-guide'),

      btnIndex: document.getElementById('btn-index'),
      btnZoomIn: document.getElementById('btn-zoom-in'),
      btnZoomOut: document.getElementById('btn-zoom-out'),
      btnReset: document.getElementById('btn-reset'),
      btnAutorotate: document.getElementById('btn-autorotate'),

      outfitSwatch: document.getElementById('outfit-swatch'),
      outfitName: document.getElementById('outfit-name'),
      toastBanner: document.getElementById('toast-banner'),

      indexDrawer: document.getElementById('index-drawer'),
      indexList: document.getElementById('index-list'),
      btnCloseIndex: document.getElementById('btn-close-index'),
      drawerGithubLink: document.getElementById('drawer-github-link'),

      profileBackdrop: document.getElementById('profile-backdrop'),
      profileAvatar: document.getElementById('profile-avatar'),
      profileEnglish: document.getElementById('profile-english'),
      profileName: document.getElementById('profile-name'),
      profileRole: document.getElementById('profile-role'),
      profileBio: document.getElementById('profile-bio'),
      profileHighlights: document.getElementById('profile-highlights'),
      profileLinks: document.getElementById('profile-links'),
      btnCloseProfile: document.getElementById('btn-close-profile'),
      btnProfileExplore: document.getElementById('btn-profile-explore'),
      btnProfileReplayGuide: document.getElementById('btn-profile-replay-guide'),

      backdrop: document.getElementById('portfolio-backdrop'),
      panelIndexTag: document.getElementById('panel-index-tag'),
      panelCoverLink: document.getElementById('panel-cover-link'),
      panelCover: document.getElementById('panel-cover'),
      panelCategory: document.getElementById('panel-category'),
      panelTitle: document.getElementById('panel-title'),
      panelDesc: document.getElementById('panel-desc'),
      panelHighlights: document.getElementById('panel-highlights'),
      panelTags: document.getElementById('panel-tags'),
      panelLink: document.getElementById('panel-link'),
      panelLinkText: document.getElementById('panel-link-text'),
      btnClosePanel: document.getElementById('btn-close-panel'),
      btnFocusLandmark: document.getElementById('btn-focus-landmark'),

      focusChip: document.getElementById('focus-chip'),
      focusChipTitle: document.getElementById('focus-chip-title'),
      btnReopenPanel: document.getElementById('btn-reopen-panel'),
    };

    this._hydrateStaticCopy();
    this._renderIndexList();
    this._renderProfileCard();
    this._bindEvents();
  }

  _hydrateStaticCopy() {
    const { brand, profile, onboarding } = this.config;
    document.title = `${brand.siteTitle} · ${brand.subtitle}`;
    this.els.loadingTitle.textContent = brand.loadingTitle;
    this.els.brandEyebrowText.textContent = brand.eyebrow;
    this.els.heroBackdropText.textContent = brand.heroBackdropText;
    if (profile && this.els.profileMiniAvatar) {
      this.els.profileMiniAvatar.src = profile.miniAvatar || profile.avatar;
    }
    if (this.els.btnProfileExploreLabel) {
      this.els.btnProfileExploreLabel.textContent = `逛逛 ${this.config.landmarks.length} 个项目地标`;
    }
    this._renderOrbitalProgress();
    if (brand.githubUrl) {
      this.els.drawerGithubLink.href = brand.githubUrl;
    }
    if (onboarding) {
      this.els.avatarBubbleText.textContent = onboarding.avatarGreeting;
      this.els.landmarkCueText.textContent = onboarding.landmarkCue;
      for (const h of onboarding.hints || []) {
        const el = this.els.guideStrip.querySelector(`[data-hint-label="${h.id}"]`);
        if (el) el.textContent = h.label;
      }
    }
  }

  _renderProfileCard() {
    const { profile } = this.config;
    if (!profile) return;

    this.els.profileAvatar.src = profile.avatar;
    this.els.profileEnglish.textContent = profile.englishName;
    this.els.profileName.textContent = profile.name;
    this.els.profileRole.textContent = profile.role;
    this.els.profileBio.textContent = profile.bio;

    this.els.profileHighlights.innerHTML = '';
    for (const h of profile.highlights || []) {
      const li = document.createElement('li');
      li.textContent = h;
      this.els.profileHighlights.appendChild(li);
    }

    this.els.profileLinks.innerHTML = '';
    for (const link of profile.links || []) {
      const a = document.createElement('a');
      a.className = 'profile-link-card';
      a.href = link.url;
      a.target = '_blank';
      a.rel = 'noopener noreferrer';
      a.innerHTML = `
        <div>
          <strong>${link.label}</strong>
          <span>${link.sub}</span>
        </div>
        <span aria-hidden="true">↗</span>
      `;
      this.els.profileLinks.appendChild(a);
    }
  }

  _renderIndexList() {
    const list = this.els.indexList;
    list.innerHTML = '';

    for (const lm of this.config.landmarks) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'index-item';
      btn.dataset.id = lm.id;
      btn.innerHTML = `
        <img class="index-thumb" src="${lm.cover}" alt="" loading="lazy" />
        <div class="index-info">
          <div class="index-num">${lm.indexLabel}</div>
          <div class="index-name">${lm.title}</div>
          <div class="index-cat">${lm.category}</div>
        </div>
      `;
      btn.addEventListener('click', () => {
        this.toggleIndexDrawer(false);
        this.callbacks.onSelectFromIndex?.(lm.id);
      });
      list.appendChild(btn);
    }
  }

  _bindEvents() {
    this.els.btnProfile.addEventListener('click', () => this.openProfile());
    this.els.btnCloseProfile.addEventListener('click', () => this.closeProfile());
    this.els.profileBackdrop.addEventListener('click', (e) => {
      if (e.target === this.els.profileBackdrop) this.closeProfile();
    });
    this.els.btnProfileExplore.addEventListener('click', () => {
      this.closeProfile();
      this.toggleIndexDrawer(true);
    });
    this.els.btnProfileReplayGuide.addEventListener('click', () => {
      this.closeProfile();
      this.showOnboarding(true);
    });

    this.els.landmarkCue.addEventListener('click', () => {
      const targetId = this.config.onboarding?.landmarkCueTargetId || this.config.landmarks[0]?.id;
      if (targetId) {
        this.markHintDone('landmark');
        this.callbacks.onSelectFromIndex?.(targetId);
      }
    });

    this.els.btnToggleOrbital?.addEventListener('click', () => {
      const collapsed = this.els.orbitalGuide.classList.toggle('is-collapsed');
      this.els.btnToggleOrbital.textContent = collapsed ? '+' : '—';
      this.els.btnToggleOrbital.setAttribute('aria-expanded', String(!collapsed));
    });

    this.els.btnWanderNext?.addEventListener('click', () => {
      const next =
        this.config.landmarks.find((lm) => !this.guideState.visitedLandmarks.has(lm.id)) ||
        this.config.landmarks[Math.floor(Math.random() * this.config.landmarks.length)];
      if (next) {
        this.callbacks.onSelectFromIndex?.(next.id);
      }
    });

    this.els.btnDismissGuide.addEventListener('click', () => this.hideOnboarding());
    this.els.btnGuide.addEventListener('click', () => {
      if (this.guideState.stripVisible) {
        this.hideOnboarding();
      } else {
        this.showOnboarding(true);
      }
    });

    this.els.btnIndex.addEventListener('click', () => {
      const willOpen = this.els.indexDrawer.classList.contains('hidden');
      this.toggleIndexDrawer(willOpen);
    });

    this.els.btnCloseIndex.addEventListener('click', () => this.toggleIndexDrawer(false));
    this.els.btnZoomIn.addEventListener('click', () => this.callbacks.onZoomIn?.());
    this.els.btnZoomOut.addEventListener('click', () => this.callbacks.onZoomOut?.());
    this.els.btnReset.addEventListener('click', () => {
      this.closePanel();
      this.hideFocusChip();
      this.callbacks.onResetPanorama?.();
    });

    this.els.btnAutorotate.addEventListener('click', () => this.callbacks.onToggleAutoRotate?.());
    this.els.btnClosePanel.addEventListener('click', () => this.closePanel());

    this.els.backdrop.addEventListener('click', (e) => {
      if (e.target === this.els.backdrop) {
        this.closePanel();
      }
    });

    this.els.btnFocusLandmark.addEventListener('click', () => {
      const lm = this.activeLandmark;
      this.closePanel();
      if (lm) {
        this.showFocusChip(lm);
        this.callbacks.onFocusLandmark?.(lm.id);
      }
    });

    this.els.btnReopenPanel.addEventListener('click', () => {
      if (this.activeLandmark) {
        this.openPanel(this.activeLandmark);
      }
    });

    window.addEventListener('keydown', (e) => {
      if (e.key === 'Escape') {
        this.closePanel();
        this.closeProfile();
        this.toggleIndexDrawer(false);
      }
    });
  }

  // --- Plan A + C Progressive Spatial Onboarding ---
  showOnboarding(isManualReplay = false) {
    clearTimeout(this.guideState.bubbleTimer);
    clearTimeout(this.guideState.autoHideTimer);

    if (isManualReplay) {
      this.guideState.completed.clear();
      this.els.guideStrip.querySelectorAll('.guide-chip').forEach((c) => c.classList.remove('is-done'));
    }

    this.guideState.stripVisible = true;
    this.guideState.bubbleVisible = true;
    this.guideState.cueVisible = true;

    this.els.guideStrip.classList.remove('is-hidden');
    this.els.btnGuide.classList.add('is-active');
    this.els.btnGuide.setAttribute('aria-pressed', 'true');

    // Greeting bubble auto-fades gently after 9s so the scene stays serene even if user just watches
    this.guideState.bubbleTimer = setTimeout(() => {
      this.guideState.bubbleVisible = false;
      this.els.avatarBubble.classList.add('is-hidden');
    }, 9000);
  }

  hideOnboarding() {
    clearTimeout(this.guideState.bubbleTimer);
    clearTimeout(this.guideState.autoHideTimer);
    this.guideState.stripVisible = false;
    this.guideState.bubbleVisible = false;
    this.guideState.cueVisible = false;

    this.els.guideStrip.classList.add('is-hidden');
    this.els.avatarBubble.classList.add('is-hidden');
    this.els.landmarkCue.classList.add('is-hidden');
    this.els.btnGuide.classList.remove('is-active');
    this.els.btnGuide.setAttribute('aria-pressed', 'false');
  }

  _renderOrbitalProgress() {
    if (!this.els.orbitalProgressDots || !this.els.orbitalProgressLabel) return;
    const total = this.config.landmarks.length;
    const count = this.guideState.visitedLandmarks.size;
    this.els.orbitalProgressLabel.textContent = `已发现 ${count} / ${total}`;
    this.els.orbitalProgressDots.innerHTML = '';
    for (const lm of this.config.landmarks) {
      const dot = document.createElement('span');
      dot.className = 'orbital-pdot' + (this.guideState.visitedLandmarks.has(lm.id) ? ' is-lit' : '');
      dot.title = lm.title;
      this.els.orbitalProgressDots.appendChild(dot);
    }
  }

  markLandmarkVisited(landmarkId) {
    if (!landmarkId) return;
    this.guideState.visitedLandmarks.add(landmarkId);
    this._renderOrbitalProgress();
  }

  markHintDone(hintId) {
    // Always light up the corresponding step on the right-side Orbital Guide
    const orbitalStep = this.els.orbitalGuide?.querySelector(`.orbital-step[data-orbital="${hintId}"]`);
    if (orbitalStep) orbitalStep.classList.add('is-done');

    if (!this.guideState.stripVisible && !this.guideState.bubbleVisible && !this.guideState.cueVisible) return;

    this.guideState.completed.add(hintId);
    const chip = this.els.guideStrip.querySelector(`.guide-chip[data-hint="${hintId}"]`);
    if (chip) chip.classList.add('is-done');

    // Walking or clicking a landmark immediately retires the avatar greeting bubble & first-stop beacon
    if (hintId === 'walk' || hintId === 'landmark') {
      this.guideState.bubbleVisible = false;
      this.els.avatarBubble.classList.add('is-hidden');
    }
    if (hintId === 'landmark' || hintId === 'drag') {
      this.guideState.cueVisible = false;
      this.els.landmarkCue.classList.add('is-hidden');
    }

    // Once user clicks a landmark OR completes 2 distinct gestures, gracefully fade out the strip
    if (hintId === 'landmark' || this.guideState.completed.size >= 2) {
      clearTimeout(this.guideState.autoHideTimer);
      this.guideState.autoHideTimer = setTimeout(() => {
        this.hideOnboarding();
      }, 900);
    }
  }

  /**
   * Updates 2D projected positions of the 3D-attached greeting bubble & first-stop landmark cue.
   */
  updateSpatialGuidePositions({ avatarScreen, landmarkScreen, isPanorama }) {
    // Avatar speech bubble
    if (this.guideState.bubbleVisible && avatarScreen && avatarScreen.visible) {
      const clampedX = Math.max(134, Math.min(window.innerWidth - 134, avatarScreen.x));
      const clampedY = Math.max(108, Math.min(window.innerHeight - 110, avatarScreen.y));
      this.els.avatarBubble.style.left = `${clampedX.toFixed(1)}px`;
      this.els.avatarBubble.style.top = `${clampedY.toFixed(1)}px`;
      this.els.avatarBubble.classList.remove('is-hidden');
    } else {
      this.els.avatarBubble.classList.add('is-hidden');
    }

    // First-stop landmark breathing beacon (shown in panorama only, avoids overlapping avatar bubble)
    const bubbleShown = this.guideState.bubbleVisible && avatarScreen && avatarScreen.visible;
    const minSep = window.innerWidth < 768 ? 195 : 135;
    const tooCloseToBubble =
      bubbleShown &&
      landmarkScreen &&
      Math.hypot(landmarkScreen.x - avatarScreen.x, landmarkScreen.y - avatarScreen.y) < minSep;

    if (this.guideState.cueVisible && isPanorama && landmarkScreen && landmarkScreen.visible && !tooCloseToBubble) {
      const clampedX = Math.max(104, Math.min(window.innerWidth - 104, landmarkScreen.x));
      const clampedY = Math.max(84, Math.min(window.innerHeight - 130, landmarkScreen.y));
      this.els.landmarkCue.style.left = `${clampedX.toFixed(1)}px`;
      this.els.landmarkCue.style.top = `${clampedY.toFixed(1)}px`;
      this.els.landmarkCue.classList.remove('is-hidden');
    } else {
      this.els.landmarkCue.classList.add('is-hidden');
    }
  }

  openProfile() {
    this.closePanel();
    this.toggleIndexDrawer(false);
    this.els.profileBackdrop.classList.remove('hidden');
  }

  closeProfile() {
    this.els.profileBackdrop.classList.add('hidden');
  }

  setLoadingProgress(percent, statusText) {
    this.els.loadingBarFill.style.width = `${Math.max(4, Math.min(100, percent))}%`;
    if (statusText) this.els.loadingStatus.textContent = statusText;
  }

  showLoadingError(message) {
    this.els.loadingError.textContent = message;
    this.els.loadingError.classList.remove('hidden');
    this.els.loadingStatus.textContent = '加载遇到问题，请检查模型文件';
  }

  finishLoading() {
    this.setLoadingProgress(100, '欢迎来到瑞峰星球');
    // Reveal planet immediately with zero artificial delay
    requestAnimationFrame(() => {
      this.els.loadingOverlay.classList.add('is-done');
      setTimeout(() => {
        this.els.loadingOverlay.classList.add('hidden');
        this.showOnboarding(false);
      }, 240);
    });
  }

  setHeroVisibility(visible) {
    this.els.heroBackdrop.classList.toggle('is-hidden', !visible);
    this.els.hudTop.classList.toggle('is-focus', !visible);
  }

  setOrbitalFocus(isCloseUpFocus) {
    this.els.orbitalGuide?.classList.toggle('is-focus', Boolean(isCloseUpFocus));
  }

  setAutoRotateState(enabled) {
    this.els.btnAutorotate.classList.toggle('is-active', enabled);
    this.els.btnAutorotate.setAttribute('aria-pressed', String(enabled));
  }

  setOutfitDisplay(outfit) {
    if (!outfit) return;
    this.els.outfitSwatch.style.background = outfit.swatch ?? outfit.topColor ?? '#38453d';
    this.els.outfitName.textContent = outfit.name ?? outfit.id;
  }

  showToast(message, durationMs = 2400) {
    if (this.toastTimer) clearTimeout(this.toastTimer);
    this.els.toastBanner.textContent = message;
    this.els.toastBanner.classList.remove('hidden');
    this.toastTimer = setTimeout(() => {
      this.els.toastBanner.classList.add('hidden');
    }, durationMs);
  }

  toggleIndexDrawer(open) {
    this.els.indexDrawer.classList.toggle('hidden', !open);
    this.els.btnIndex.setAttribute('aria-expanded', String(open));
  }

  highlightIndexItem(landmarkId) {
    const items = this.els.indexList.querySelectorAll('.index-item');
    items.forEach((el) => {
      el.classList.toggle('is-selected', el.dataset.id === landmarkId);
    });
  }

  openPanel(landmark) {
    this.activeLandmark = landmark;
    this.closeProfile();
    this.toggleIndexDrawer(false);
    this.highlightIndexItem(landmark.id);

    this.els.panelIndexTag.textContent = landmark.indexLabel ?? '作品';
    this.els.panelCover.src = landmark.cover;
    this.els.panelCover.alt = landmark.title;
    this.els.panelCoverLink.href = landmark.url || '#';
    this.els.panelCategory.textContent = landmark.category ?? '';
    this.els.panelTitle.textContent = landmark.title;
    this.els.panelDesc.textContent = landmark.description;

    this.els.panelHighlights.innerHTML = '';
    for (const h of landmark.highlights || []) {
      const li = document.createElement('li');
      li.textContent = h;
      this.els.panelHighlights.appendChild(li);
    }

    this.els.panelTags.innerHTML = '';
    for (const tag of landmark.tags || []) {
      const span = document.createElement('span');
      span.className = 'dialog-tag';
      span.textContent = tag;
      this.els.panelTags.appendChild(span);
    }

    this.els.panelLink.href = landmark.url || '#';
    this.els.panelLinkText.textContent = landmark.urlLabel || '打开作品';

    this.els.backdrop.classList.remove('hidden');
  }

  closePanel() {
    this.els.backdrop.classList.add('hidden');
  }

  showFocusChip(landmark) {
    this.activeLandmark = landmark;
    this.els.focusChipTitle.textContent = landmark.title;
    this.els.focusChip.classList.remove('hidden');
  }

  hideFocusChip() {
    this.els.focusChip.classList.add('hidden');
  }
}
