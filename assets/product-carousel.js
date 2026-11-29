/* Wrapped so the class binding stays local: several sections each tag this
   file, and a top-level `class ProductCarousel` would be re-declared on every
   extra copy and throw before it could run. */
(() => {
  class ProductCarousel extends HTMLElement {
    connectedCallback() {
      this.tabs = Array.from(this.querySelectorAll('.product-carousel_wrapper_controls_tabs_tab'));
      this.panels = Array.from(this.querySelectorAll('.product-carousel_wrapper_stage_panel'));
      this.prevButton = this.querySelector('.product-carousel_wrapper_stage_prev');
      this.nextButton = this.querySelector('.product-carousel_wrapper_stage_next');
      this.dotsContainer = this.querySelector('[data-dots]');
      this.viewAllLinks = Array.from(this.querySelectorAll('[data-view-all-link]'));
      this.activeIndex = 0;

      this.tabs.forEach((tab, index) => {
        tab.addEventListener('click', () => this.selectTab(index));
      });
      this.prevButton?.addEventListener('click', () => this.scrollByPage(-1));
      this.nextButton?.addEventListener('click', () => this.scrollByPage(1));

      // Bind every panel, not just the one open at start: switching tabs swaps
      // the track, and a listener left on the old one stops updating the dots.
      this.panels.forEach((panel) => {
        const track = panel.querySelector('.product-carousel_wrapper_stage_panel_track');
        track?.addEventListener('scroll', () => this.updateActiveDot(), { passive: true });
        // A mouse drags the row like a finger swipes it (assets/swipe.js).
        window.zinaraDragScroll?.(track);
      });
      // The tab chips scroll sideways on phones; same gesture for a mouse.
      window.zinaraDragScroll?.(this.querySelector('.product-carousel_wrapper_controls'));

      // Rebuild on real size changes, not just window resize: connectedCallback
      // can run before the section stylesheet has applied, and a track measured
      // then looks like it fits on one page, so no dots would appear at all.
      //
      // The first build happens in the observer's first callback rather than
      // here. That callback arrives after the browser has laid the page out
      // and before it paints, so the dots and arrows are just as present on the
      // first frame - but measuring here, mid-parse, forced an extra layout of
      // everything above for each carousel on the page.
      if ('ResizeObserver' in window && this.activePanel) {
        let built = false;
        this.resizeObserver = new ResizeObserver(() => {
          if (!built) {
            built = true;
            this.buildDots();
          }
          this.scheduleRebuild();
        });
        this.resizeObserver.observe(this.activePanel);
      } else {
        this.buildDots();
        if (!('ResizeObserver' in window)) window.addEventListener('resize', () => this.buildDots());
      }
    }

    disconnectedCallback() {
      this.resizeObserver?.disconnect();
      if (this.rebuildFrame) cancelAnimationFrame(this.rebuildFrame);
    }

    scheduleRebuild() {
      if (this.rebuildFrame) cancelAnimationFrame(this.rebuildFrame);
      this.rebuildFrame = requestAnimationFrame(() => {
        this.rebuildFrame = null;
        this.buildDots();
      });
    }

    get activePanel() {
      return this.panels[this.activeIndex]?.querySelector(
        '.product-carousel_wrapper_stage_panel_track',
      );
    }

    selectTab(index) {
      if (index === this.activeIndex) return;
      this.activeIndex = index;
      window.zinaraTrack?.('product_tab_select', {
        section_name: this.dataset.analyticsSection,
        tab_name: this.tabs[index]?.textContent.trim(),
        tab_position: index + 1,
      });

      this.tabs.forEach((tab, i) => {
        tab.classList.toggle('is-active', i === index);
        tab.setAttribute('aria-selected', String(i === index));
      });
      this.panels.forEach((panel, i) => {
        panel.classList.toggle('is-active', i === index);
        panel.toggleAttribute('hidden', i !== index);
      });

      const url = this.tabs[index]?.dataset.collectionUrl;
      if (url) {
        this.viewAllLinks.forEach((link) => {
          link.href = url;
        });
      }

      this.buildDots();
    }

    scrollByPage(direction) {
      const track = this.activePanel;
      if (!track) return;

      const maxScroll = track.scrollWidth - track.clientWidth;
      if (maxScroll <= 0) return;

      // Advance by whole cards so every move lands on a snap point.
      const step = window.carouselScroll.step(track);
      const distance =
        step > 0 ? Math.max(1, Math.floor(track.clientWidth / step)) * step : track.clientWidth;

      const current = track.scrollLeft;
      const target = current + distance * direction;

      // Clamp before wrapping. Jumping straight back to 0 the moment a page
      // overshoots leaves the last stretch of cards unreachable.
      let destination;
      if (direction > 0) {
        destination = current >= maxScroll - 1 ? 0 : Math.min(target, maxScroll);
      } else {
        // Back to the page boundary below, not one page-width back from
        // wherever the last page stopped: a last page that is only partly full
        // ends short of a boundary, and stepping a full width back from there
        // landed mid-page.
        destination = current <= 1 ? maxScroll : Math.max(Math.floor((current - 1) / distance) * distance, 0);
      }

      window.carouselScroll.to(track, destination);
    }

    buildDots() {
      const track = this.activePanel;
      // Arrows only when the open tab has more cards than fit (a tab whose
      // collection is empty, or short, has nothing to page through).
      const scrollable = Boolean(track && track.scrollWidth - track.clientWidth > 1);
      [this.prevButton, this.nextButton].forEach((button) => {
        if (button) button.hidden = !scrollable;
      });
      if (!track || !this.dotsContainer) return;

      const pageWidth = track.clientWidth;
      const pageCount = pageWidth > 0 ? Math.ceil(track.scrollWidth / pageWidth) : 1;

      this.dotsContainer.innerHTML = '';
      if (pageCount <= 1) return;

      for (let i = 0; i < pageCount; i += 1) {
        const dot = document.createElement('button');
        dot.type = 'button';
        dot.className = 'product-carousel_wrapper_dots_dot';
        if (i === 0) dot.classList.add('is-active');
        dot.setAttribute('aria-label', `Go to page ${i + 1}`);
        dot.addEventListener('click', () => {
          const maxScroll = track.scrollWidth - track.clientWidth;
          window.carouselScroll.to(track, (i / (pageCount - 1)) * maxScroll);
        });
        this.dotsContainer.appendChild(dot);
      }

      this.updateActiveDot();
    }

    updateActiveDot() {
      const track = this.activePanel;
      if (!track || !this.dotsContainer) return;
      const dots = Array.from(this.dotsContainer.children);
      if (dots.length === 0) return;

      // Spread the dots over the distance the track can actually travel, so the
      // last dot lights up at the end of the scroll rather than a page beyond it.
      const maxScroll = track.scrollWidth - track.clientWidth;
      const progress = maxScroll > 0 ? track.scrollLeft / maxScroll : 0;
      const current = Math.round(progress * (dots.length - 1));
      dots.forEach((dot, i) => dot.classList.toggle('is-active', i === current));
    }
  }

  if (!customElements.get('product-carousel'))
    customElements.define('product-carousel', ProductCarousel);
})();
