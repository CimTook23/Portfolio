// ============================================================
// Jaydon — Portfolio
// Mobile nav toggle, scroll-reveal, project filtering, theme toggle
// ============================================================

(function () {
  "use strict";

  /* ---------- light/dark mode toggle ----------
     The saved preference is already applied to <html data-theme> by
     the inline script in <head> (before first paint, to avoid a
     flash of the wrong theme) — this just wires up the button to
     flip it and persist the choice. All the actual color-swapping is
     CSS. That attribute now selects a full token palette in style.css
     (html[data-theme="light"]), not the old invert(1) filter. */
  /* ---------- custom cursor ----------
     A 38px ring (styled in style.css) that follows the pointer with a
     little lag and smears in the direction of travel.

     The smear is a stretch, not a blur. filter: blur() strong enough to
     read as speed would erase a 1px stroke outright, so the ring is
     elongated along its own velocity vector and thinned across it — the
     shape a circle actually takes when it moves faster than a frame — and
     only a light blur is layered on top of that.

     Two positions are tracked deliberately. `tx/ty` is where the pointer
     genuinely is; `x/y` is the ring, which eases toward it. The gap
     between them IS the velocity the smear is derived from, so the lag
     that makes the ring feel weighty is the same quantity that drives the
     blur — one behaviour, not two that have to be kept in sync. */
  const finePointer = window.matchMedia("(pointer: fine)");
  if (finePointer.matches) {
    const ring = document.createElement("div");
    ring.className = "cursor-ring";
    ring.setAttribute("aria-hidden", "true");
    document.body.appendChild(ring);

    const reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    const EASE = 0.2;                 /* the original per-frame-at-60fps feel — converted to a rate below, never used as a multiplier directly */
    const RADIUS = 19;                /* half of the 38px box — the ring is positioned by its centre */

    /* ---- why this is a per-SECOND rate and not a per-frame fraction ----
       `x += (tx - x) * 0.2` closes a fifth of the remaining gap every
       FRAME, which makes the ring's weight a function of how fast the
       machine happens to be rendering: at 60fps the gap is 80% closed in
       ~7 frames = 116ms, but at 30fps those same 7 frames take 233ms and
       the ring feels twice as heavy. Nothing about the pointer changed —
       only the frame budget did. That's why the ring drags on the Play
       page and on smaller/slower viewports specifically, where the 3D
       model and the page's backdrop-filters are competing for the same
       frames.

       This is the identical bug head-track.js already documents fixing
       for the model's head ("a flat per-FRAME lerp ... is frame-RATE
       dependent"); the cursor was simply never given the same treatment.
       Same conversion, same 60fps baseline, so the ring's feel on a
       display that was already hitting 60fps is unchanged — it just now
       feels the same everywhere else too.

       Solving (1 - EASE) per 1/60s for a continuous decay rate:
         factor = 1 - e^(-DECAY_RATE * dt) */
    const DECAY_RATE = -Math.log(1 - EASE) * 60;

    /* The smear had the same unit bug for the same reason. `speed` was
       px-per-FRAME, so one physical mouse flick produced a bigger number
       — and so more stretch — purely because the frame took longer. The
       ring got visibly fatter on exactly the viewports where it was
       already lagging, which is most of what "heavier" was. This is the
       original 0.028 re-expressed against px-per-SECOND, so the rendered
       stretch at 60fps is unchanged.

       There is no blur companion to this constant any more. The loop used
       to also write `filter: blur(Npx)` every frame, and that single line
       was almost the entire render cost of this cursor: `transform` is a
       compositor property, so moving/stretching the ring never touches
       paint, but a CHANGING filter radius forces the element to be
       re-rasterised and put through a GPU blur pass on every frame it
       moves. A real system cursor is composited by the OS and costs the
       page nothing, so a per-frame raster is the one thing that could
       never match it. The directional stretch survives — it was always
       doing most of the work of reading as speed (see .cursor-ring's own
       comment in style.css), and being part of `transform` it is free. */
    const STRETCH_PER_SPEED = 0.028 / 60;

    let tx = 0, ty = 0, x = 0, y = 0, px = 0, py = 0, live = false, raf = 0;
    let lastFrame = 0;
    let lastHotTarget = null;   // see the pointermove handler for why

    const loop = (now) => {
      /* clamped so a frame dropped to a stall (tab wake, a long task)
         can't teleport the ring or spike the smear on the frame after */
      const dt = lastFrame ? Math.min((now - lastFrame) / 1000, 1 / 15) : 1 / 60;
      lastFrame = now;

      const factor = reduced ? 1 : 1 - Math.exp(-DECAY_RATE * dt);
      x += (tx - x) * factor;
      y += (ty - y) * factor;

      // px per second, not per frame — see STRETCH_PER_SPEED above
      const vx = (x - px) / dt, vy = (y - py) / dt;
      px = x; py = y;

      let transform = `translate3d(${x - RADIUS}px, ${y - RADIUS}px, 0)`;

      if (!reduced) {
        const speed = Math.hypot(vx, vy);
        /* 1 at rest, capped so a fast flick across a wide monitor cannot
           stretch the ring into a line */
        const stretch = Math.min(1 + speed * STRETCH_PER_SPEED, 1.85);
        /* thinning across the direction of travel preserves the ring's
           area, which is what stops the smear reading as "it got bigger" */
        const squash = 1 / (1 + (stretch - 1) * 0.55);
        const angle = Math.atan2(vy, vx);
        transform += ` rotate(${angle}rad) scale(${stretch}, ${squash})`;
      }

      ring.style.transform = transform;

      /* the loop stops once the ring has caught up — no rAF ticking
         forever behind a still mouse */
      if (Math.abs(tx - x) > 0.1 || Math.abs(ty - y) > 0.1) {
        raf = requestAnimationFrame(loop);
      } else {
        raf = 0;
        // so the next kick starts from a fresh 1/60 rather than measuring
        // dt across however long the pointer sat still
        lastFrame = 0;
      }
    };

    const kick = () => { if (!raf) raf = requestAnimationFrame(loop); };

    window.addEventListener("pointermove", (e) => {
      tx = e.clientX; ty = e.clientY;
      if (!live) {
        /* jump to the first known position rather than sliding in from
           0,0, then fade in */
        live = true;
        x = tx; y = ty; px = tx; py = ty;
        ring.classList.add("is-live");
      }
      /* Contracts over anything clickable, standing in for the system
         pointer this replaces.

         closest() walks every ancestor of the target against a
         seven-selector list, and this handler runs on every pointermove
         the browser delivers — but the answer can only change when the
         pointer crosses from one element into another, which is a small
         fraction of those events. Comparing the target first turns the
         common case (moving within the element you are already over) into
         one reference check. The browser is already tracking exactly this
         to resolve :hover for a normal cursor; this is the cheapest way
         to avoid doing it a second time in script. */
      const target = e.target instanceof Element ? e.target : null;
      if (target !== lastHotTarget) {
        lastHotTarget = target;
        ring.classList.toggle(
          "is-hot",
          !!(target && target.closest('a, button, [role="button"], input, textarea, select, summary'))
        );
      }
      kick();
    }, { passive: true });

    /* the ring would otherwise hang at the last known edge position when
       the pointer leaves the window entirely */
    document.addEventListener("pointerleave", () => ring.classList.remove("is-live"));
    document.addEventListener("pointerenter", () => { if (live) ring.classList.add("is-live"); });
  }

  const themeToggle = document.getElementById("themeToggle");

  if (themeToggle) {
    themeToggle.setAttribute(
      "aria-pressed",
      String(document.documentElement.dataset.theme === "light")
    );

    themeToggle.addEventListener("click", () => {
      const goingLight = document.documentElement.dataset.theme !== "light";

      if (goingLight) {
        document.documentElement.dataset.theme = "light";
      } else {
        delete document.documentElement.dataset.theme;
      }

      localStorage.setItem("theme", goingLight ? "light" : "dark");
      themeToggle.setAttribute("aria-pressed", String(goingLight));
    });
  }

  /* ---------- smooth (eased) wheel scrolling, sitewide ----------
     CSS's `scroll-behavior: smooth` (see style.css) only smooths
     scrolling that's already programmatic — anchor links, .scrollTo()
     calls — it does nothing for ordinary mouse-wheel/trackpad scrolling,
     which still jumps in the browser's normal stepped increments. This
     is what actually smooths THAT: on every wheel tick, instead of
     letting the browser move the page immediately, it nudges a target
     scroll position and then eases the real scroll position toward that
     target a little more each animation frame (lerp — linear
     interpolation) — the classic "buttery"/momentum scroll feel used by
     libraries like Lenis (confirmed on kynejang.com, the reference site
     asked for here, via its `lenis-*` class names) rather than an
     off-the-shelf library, both to avoid a new dependency and because
     the effect itself is a short, well-known technique, not something
     that needs a library for a single global listener.

     Deliberately still uses the real window.scrollTo (not a transformed
     wrapper element, the OTHER common way to build this) — the whole
     site leans on position: sticky (.hero, .case-studies__side), which
     only tracks the page's ACTUAL scroll position; a transform-based
     version would decouple the two and break every sticky element
     that's been tuned so far. { behavior: "instant" } on each frame's
     scrollTo is required, not just a style choice — without it, the
     page's own scroll-behavior: smooth would try to additionally
     animate every one of these already-animated per-frame calls,
     compounding into visible lag instead of one smooth motion. */
  const prefersReducedMotion = window.matchMedia(
    "(prefers-reduced-motion: reduce)"
  ).matches;

  if (!prefersReducedMotion) {
    const EASE = 0.18; // lower = smoother/slower catch-up, higher = snappier — was 0.09, which read as "heavy"/laggy (each frame only closed 9% of the remaining distance to the target); doubled so the page catches up to the cursor's input noticeably faster while keeping a touch of the eased feel, not raw stepped wheel ticks
    const LINE_HEIGHT = 40; // px per "line" — normalizes deltaMode: 1 wheel events (Firefox, some mice)

    let targetY = window.scrollY;
    let currentY = window.scrollY;
    let animating = false;

    /* Set while something OTHER than the wheel owns the scroll — in
       practice a fragment link: the hero's jump buttons, an entry in the
       contents list, "Go back up".

       Those move the page through the browser's own smooth scrolling,
       and this loop knew nothing about it. Click one while a wheel tick
       is still coasting and both are writing a scroll position on the
       same frames; this one wins, because it rewrites every frame until
       it reaches a target set before the click. The visible result is an
       anchor that simply does not work — but only sometimes, which is
       what made it look like a broken link rather than a scroll conflict.
       Wait for the easing to settle first and the same link is fine.

       So: hand the scroll over, and pick it up again from wherever the
       page actually ended up on the next wheel tick. */
    let suspended = false;

    document.addEventListener("click", (e) => {
      const link = e.target.closest && e.target.closest('a[href^="#"]');
      if (link) suspended = true;
    });

    const maxScrollY = () =>
      document.documentElement.scrollHeight - window.innerHeight;

    const tick = () => {
      if (suspended) {
        animating = false;
        return;
      }

      currentY += (targetY - currentY) * EASE;
      const settled = Math.abs(targetY - currentY) < 0.5;
      if (settled) currentY = targetY;

      window.scrollTo({ top: currentY, left: 0, behavior: "instant" });

      if (settled) {
        animating = false;
      } else {
        requestAnimationFrame(tick);
      }
    };

    window.addEventListener(
      "wheel",
      (e) => {
        let delta = e.deltaY;
        if (e.deltaMode === 1) delta *= LINE_HEIGHT;
        else if (e.deltaMode === 2) delta *= window.innerHeight;

        // taking over the page's own scroll only — an element with its
        // own overflow (a scrollable code block, a modal) should still
        // wheel-scroll natively instead of fighting this
        if (e.target.closest("[data-native-scroll]")) return;

        // a trackpad pinch (and Ctrl + mouse wheel) arrives as a wheel
        // event with ctrlKey set — that's the browser's zoom, so leave
        // it alone instead of turning it into a vertical scroll. Same
        // for a mostly-sideways swipe: there's nothing vertical to ease,
        // and swallowing it would block horizontal scrolling and
        // Chrome's two-finger swipe back/forward on a MacBook.
        if (e.ctrlKey) return;
        if (Math.abs(e.deltaX) > Math.abs(e.deltaY)) return;

        e.preventDefault();

        /* Adopt the real scroll position before adding to it, whenever
           this loop is not already mid-animation. Otherwise targetY is
           whatever the last wheel gesture left behind, and anything that
           moved the page since — an anchor jump, a scrollbar drag, a
           Page Down, find-in-page — is undone by the first wheel tick
           after it, snapping the reader back to where they used to be. */
        if (suspended || !animating) {
          suspended = false;
          targetY = currentY = window.scrollY;
        }

        targetY = Math.min(Math.max(targetY + delta, 0), maxScrollY());

        if (!animating) {
          animating = true;
          requestAnimationFrame(tick);
        }
      },
      { passive: false }
    );

    // keeps targetY in sync with scrolling this listener didn't cause
    // itself (keyboard, scrollbar drag, an anchor-link jump) — otherwise
    // the next wheel tick would yank the page back to a stale target
    window.addEventListener("scroll", () => {
      if (!animating) {
        targetY = window.scrollY;
        currentY = window.scrollY;
      }
    }, { passive: true });
  }

  /* ---------- heroes: fit the space below the nav, never crop ----------
     Three separate heroes have the same blind spot: .hero (homepage),
     .cs-hero (case studies) and .dm-hero (Play). Every fluid value in all
     three is vw-driven, so none of them can see viewport HEIGHT at all. A
     2560×1440 monitor and a 1920×1080 laptop land within a few hundred px
     of each other in width but nearly 600px apart in available height,
     and the design was calibrated on the taller one — so on the laptop
     the bottom of each hero fell past the fold (or got clipped outright
     by .hero/.dm-hero's overflow: hidden).

     The nav is measured once here for all three. It used to be read as
     .hero's own offsetTop, which is correct — nav-wrap sits in normal
     flow directly above it — but homepage-only: .cs-hero and .dm-hero are
     different class tokens, so that entire block was a no-op on every
     other page. Reading .nav-wrap directly is what makes this shared.

     Why this is in JS at all: --hero-fit depends on the hero's natural
     (unshrunk) content height, and that height depends on --hero-fit.
     calc() can't express a fixed point, and a container query can't
     either — cqh would be reading the very height being solved for. The
     old CSS sidestepped it with a hard-coded 1070px natural-height
     constant that had to be re-swept across widths by hand whenever
     anything inside the hero changed; measuring the live page instead
     retires both the constant and the sweep. */
  const navWrap = document.querySelector(".nav-wrap");

  /* .nav-wrap is position: absolute now — a layer over the page rather
     than a block in flow — so `main` pays back the space it stopped
     occupying via padding-top: var(--nav-h). That variable has to come
     from the real measured bar, because the bar's height is a stack of
     clamps against --nav-fit and is not expressible in CSS on its own.
     Kept in sync here so one resize handler drives both this and the
     hero solving below. */
  const syncNavHeight = () => {
    const navHeight = navWrap ? navWrap.getBoundingClientRect().height : 0;
    document.documentElement.style.setProperty("--nav-h", `${navHeight}px`);
    return navHeight;
  };

  const availableBelowNav = () => {
    const navHeight = navWrap ? navWrap.getBoundingClientRect().height : 0;
    return Math.max(window.innerHeight - navHeight, 0);
  };

  /* The problem this whole block exists for is the wide-but-short window.
     In portrait the page is expected to scroll and shrinking type to force
     a hero into one screenful just makes it hard to read — a phone was
     rendering the case-study title at 52px instead of 78px that way, which
     breaks the stylesheet's own rule that width-driven behaviour (phones,
     tablets) stays exactly as it was. So portrait gets no proportional
     shrink, only the safety net where a hero would otherwise be clipped
     outright. */
  const isLandscape = () => window.innerWidth > window.innerHeight;

  /* The share of the space below the nav the hero's content is allowed to
     occupy. The two heroes need different values, for a structural reason
     rather than a taste one:

     .hero's designed trailing space is .hero__intro's 4th grid row, a 1fr
     spacer that sits OUTSIDE the measured natural height (natural is the
     title-to-paragraph stack plus the hero's own padding). Solving for
     "content exactly fills the available height" would therefore squeeze
     that spacer to nothing and change how the reference display renders.
     0.831 is measured off that display — 960px of content in 1155px of
     available height — and makes the slack scale WITH the hero, so a
     short window shows the same composition instead of a tighter one. It
     also lands --hero-fit at exactly 1 there, i.e. unchanged.

     .cs-hero was on a fill of 1 until the meta band became bottom-aligned
     (.cs-hero__meta, margin-top: auto). A fill of 1 asks solveFit to
     shrink the content until it EXACTLY fills the available height, which
     leaves auto exactly zero slack to distribute — so the moment a window
     was short enough to push fit below 1, every bit of air between the
     tags and the band vanished at once and the composition collapsed
     upward. Measured on Faculty of Environment: at 2560x1272 the gap was
     302px (24% of the viewport, fit 1, 206px of slack); at 1673x750 it
     was 76px (10%, fit 0.856, zero slack). Same page, same layout, two
     completely different compositions.

     0.85 reserves 15% of the available height as guaranteed slack at
     every viewport height, so auto always has something to distribute and
     the gap stays proportional: that same page now reads 23.7% and 21.9%
     at those two sizes.

     This is NOT a return to the old 0.783, which was wrong for a
     different reason — back then the gap above the band was a fixed
     10-21rem, so reserving headroom shrank every hero to Aira's
     proportions whether or not it needed it. With the band bottom-aligned
     the reserve is absorbed by auto rather than by scaling, so a hero
     that already fits is left alone: Aira and Ground FX still solve to
     fit 1 at 1673x750 and are not scaled down at all. Only a hero that
     genuinely overflows — Faculty of Environment's two-line title — pays
     for it, which is the actual requirement. */
  const HERO_FILL = 0.831;
  const CS_HERO_FILL = 0.85;

  /* Not every part of a hero actually takes the multiplier: the case-study
     tag pills, meta column and CTA buttons are plain text at a fixed size,
     so their height is the same at any --hero-fit. That makes the rendered
     height affine in the fit — rigid + elastic × fit — not proportional to
     it, and a single sample would read the whole thing as elastic and
     under-shrink. (Solving off one sample put the case-study buttons ~30px
     BELOW the fold on a 1524×671 laptop, which is the bug this is fixing.)

     Two samples separate the two parts exactly, no iteration needed:
       h(1)   = rigid + elastic
       h(0.5) = rigid + elastic / 2
     so rigid = 2·h(0.5) − h(1) and elastic = 2·(h(1) − h(0.5)).

     MIN_FIT is the backstop for a window so short that even the rigid part
     alone overruns it — the fit would go to zero or negative and collapse
     the title entirely. .cs-hero has no overflow: hidden (deliberately —
     its background grid breaks out to full viewport width), so past that
     floor the hero just runs long and stays scrollable, which is a better
     failure than an invisible title. */
  const MIN_FIT = 0.25;

  const solveFit = (element, measureHeight, fill) => {
    const target = availableBelowNav() * fill;

    element.style.setProperty("--hero-fit", "1");
    const atFull = measureHeight();
    element.style.setProperty("--hero-fit", "0.5");
    const atHalf = measureHeight();

    const rigid = 2 * atHalf - atFull;
    const elastic = 2 * (atFull - atHalf);

    const fit = elastic > 0 ? (target - rigid) / elastic : 1;
    element.style.setProperty(
      "--hero-fit",
      `${Math.max(MIN_FIT, Math.min(1, fit))}`
    );
  };

  /* .hero__grid--homepage lives at the body level (see index.html) so it
     isn't clipped by .hero's own overflow: hidden or pushed down by the
     nav-wrap's layout space. Its top/left/right are pinned via CSS, but
     its height has to reach from the true page top through the bottom of
     .hero — computed here, and after the hero itself since it reads
     .hero's rendered bottom edge. */
  const hero = document.querySelector(".hero");
  const homepageHeroGrid = document.querySelector(".hero__grid--homepage");
  const heroTitle = hero && hero.querySelector(".hero__title");
  const heroDesc = hero && hero.querySelector(".hero__desc");

  const sizeHomepageHero = () => {
    if (!hero) return;

    hero.style.height = `${availableBelowNav()}px`;

    if (heroTitle && heroDesc) {
      /* .hero__intro's trailing 1fr row soaks up whatever slack is left,
         so measuring .hero__intro would just report "however much room
         there was", not "however much the content needs". The title's top
         edge through the paragraph's bottom edge is the real stack, gaps
         included; the hero's own padding is the rest of the budget.

         offsetTop/offsetHeight rather than getBoundingClientRect because
         both of these elements are .reveal, i.e. translateY(24px) easing
         to 0 over 0.7s. Rects would fold that animation into the
         measurement, and since the two can be at different points in it,
         the stack would measure short by up to 24px. Offsets report the
         layout box and ignore transforms; both elements share
         .hero__intro as their offsetParent, so the difference is exact. */
      const measureStack = () => {
        const style = getComputedStyle(hero);
        return (
          heroDesc.offsetTop +
          heroDesc.offsetHeight -
          heroTitle.offsetTop +
          parseFloat(style.paddingTop) +
          parseFloat(style.paddingBottom)
        );
      };

      // .hero clips (overflow: hidden), so portrait still gets a fit —
      // just a fill of 1, which shrinks only far enough to avoid cropping
      // rather than also reserving the trailing spacer's share
      solveFit(hero, measureStack, isLandscape() ? HERO_FILL : 1);

      /* --hero-fit tops out at 1, so past the reference display the
         content stops growing but the hero kept stretching to the full
         window — on a tall window that was all extra empty space under
         the paragraph before the case studies. Cap the hero at the
         height that keeps the reference proportion (content = HERO_FILL
         of the hero). Anywhere the content had to shrink to fit this
         works out taller than the window, so min() leaves those alone. */
      const capped = measureStack() / HERO_FILL;
      if (capped < availableBelowNav()) {
        hero.style.height = `${Math.round(capped)}px`;
      }
    }

    if (homepageHeroGrid) {
      const heroBottom = hero.getBoundingClientRect().bottom + window.scrollY;
      homepageHeroGrid.style.height = `${heroBottom}px`;
    }
  };

  /* .cs-hero has no height of its own — it's a normal-flow section — so
     its own rendered height IS the measurement, no stack-summing needed.
     It's also the hero with the most rigid content (title, tags, meta),
     so it leans hardest on solveFit's two-sample split. Its dominant
     contributor is the margin-top above .cs-hero__meta — a pure-vw
     10–21rem gap that used to hold full desktop size on a short window
     and push the hero's last row a couple of hundred pixels below the
     fold. (.cs-hero__actions owned that margin until the jump links
     moved out of the hero into their own .cs-jump section; the meta
     band inherited both the gap and the y-position.) */
  const csHero = document.querySelector(".cs-hero");

  const sizeCaseStudyHero = () => {
    if (!csHero) return;
    // nothing clips here, so portrait can simply run long and scroll the
    // way it always has
    if (!isLandscape()) {
      csHero.style.setProperty("--hero-fit", "1");
      csHero.style.minHeight = "";
      return;
    }

    /* Two steps, and the order matters.

       solveFit models height as linear in --hero-fit (it samples at 1 and
       0.5 and solves). A min-height would clamp one or both samples and
       break that linearity, handing back a nonsense fit — so the floor is
       cleared first and the hero is measured at its natural content
       height. */
    csHero.style.minHeight = "";
    solveFit(csHero, () => csHero.getBoundingClientRect().height, CS_HERO_FILL);

    /* Then fill the screen. solveFit clamps at Math.min(1, fit), so it can
       shrink a hero that overflows but never stretch one that comes up
       short — a one-line title (Aira, Ground FX) sat at fit: 1 and ended
       well above the fold, letting the .cs-jump links show on the first
       screen while a two-line title (Faculty of Environment) filled it.
       This floor closes that gap without scaling type UP: the extra
       height is absorbed by .cs-hero__meta's margin-top: auto, which
       parks the band on the hero's bottom edge in every case. */
    csHero.style.minHeight = `${availableBelowNav()}px`;
  };

  /* The Play hero is a fixed 2540×1266 canvas scaled by a single
     transform (see .dm-hero__stage) — deliberately, so the composition
     never reflows piece by piece. That scale was width-only, which meant
     the section's height was always viewport width × 0.4984 regardless of
     how short the window was. Giving the scale a second arm keeps the
     one-transform contract intact while letting height constrain it too.

     The height arm measures against the canvas's CONTENT height, not the
     full 1266: the rest is empty background below the last thing that
     renders, and letting that spill past the fold is exactly what the
     reference display already does. Fitting all 1266 would shrink the
     Play hero there too. Derived from the live layout rather than
     hard-coded so it can't drift out of sync with the composition.

     .dm-hero__content is the anchor (the block wrapping the title and
     paragraph) rather than any one child, so this keeps working as
     things are added to or removed from the hero — it was measured off
     the CTA buttons until those were dropped, at which point a missing
     element would have disabled the height fit for the whole page. */
  const dmHero = document.querySelector(".dm-hero");
  const dmStage = dmHero && dmHero.querySelector(".dm-hero__stage");
  const dmContent = dmHero && dmHero.querySelector(".dm-hero__content");
  const STAGE_WIDTH = 2540;
  const STAGE_HEIGHT = 1266;
  // last value actually written to --stage-fit — see the write below for
  // why re-writing an unchanged one is worth avoiding
  let lastStageFit = -1;

  /* Same role as HERO_FILL above: the share of the space below the nav
     that the canvas's content is allowed to occupy, measured off the
     reference display where the layout is already right. This was
     effectively 1 — "shrink only far enough not to overflow" — which is
     why the fit sat dormant at 1 and let the paragraph run down to the
     bottom edge on a short window while leaving a third of the monitor
     empty. Solving against the monitor's own ratio instead keeps that
     display at exactly 1 and makes every shorter one match it. */
  const DM_HERO_FILL = 0.71;

  /* Below this the Play hero is not a scaled canvas at all — see the
     .dm-hero phone block in style.css. The 2540x1266 stage only works
     while it is wide enough to stay legible after the scale-down; on a
     phone it lands at ~0.17, which renders the whole hero 280px tall on a
     932px screen and squeezes the paragraph into a 152px-wide column ~18
     lines deep, past the bottom of the stage and into overflow: hidden.
     CSS lays it out in normal flow there instead, so everything this
     function solves for is the wrong question and the inline height it
     writes would pin the section back to the canvas's aspect. */
  const PLAY_HERO_STAGE_MIN = 769;

  const sizePlayHero = () => {
    if (!dmHero || !dmStage || !dmContent) return;

    if (window.innerWidth < PLAY_HERO_STAGE_MIN) {
      // hand the box back to CSS, and undo anything a wider layout left
      dmHero.style.height = "";
      dmStage.style.removeProperty("--stage-fit");
      lastStageFit = -1;
      return;
    }

    /* --stage-scale is left entirely alone (pure CSS, width-driven). All
       this touches is --stage-fit, the second factor that multiplies the
       transform without the type dividing it back out — see the stage's
       own comment for why shrinking --stage-scale instead makes the
       canvas grow rather than shrink. Because the canvas geometry is
       fixed with respect to --stage-fit, the rendered height is exactly
       linear in it and one measurement inverts it. */
    /* .dm-hero's own width would be self-reinforcing: an over-large scale
       overflows the stage, which widens the page, which widens .dm-hero,
       which stops the width arm ever pulling back. Clamping to the
       viewport breaks that loop, and still honours a narrower wrapper. */
    const frameWidth = Math.min(
      dmHero.clientWidth,
      document.documentElement.clientWidth
    );

    /* Measured with offsetTop/offsetHeight, not getBoundingClientRect:
       those report the untransformed layout box, so they're already in
       canvas units AND they ignore the .reveal entry animation's own
       transform, which would otherwise have the content still mid-flight
       when this runs. Walking the offsetParent chain because
       .dm-hero__row is positioned, so it — not the stage — is the
       content's offsetParent. */
    let canvasBottom = 0;
    let node = dmContent;
    while (node && node !== dmStage) {
      canvasBottom += node.offsetTop;
      node = node.offsetParent;
    }
    /* The walk already lands at the stage's own top edge — its 170px top
       padding is inside those offsets, not on top of them. The bottom
       padding is added deliberately though: it's the canvas's designed
       breathing room under the content, and counting it is what keeps the
       last line off the very bottom edge of the viewport. */
    canvasBottom +=
      dmContent.offsetHeight +
      (parseFloat(getComputedStyle(dmStage).paddingBottom) || 0);

    // matches .dm-hero__stage's own calc(100cqw / 2540px) exactly
    const stageScale = frameWidth / STAGE_WIDTH;
    const renderedBottom = canvasBottom * stageScale;

    const fit =
      renderedBottom > 0
        ? Math.min(1, (availableBelowNav() * DM_HERO_FILL) / renderedBottom)
        : 1;

    /* Writing --stage-fit is not a free style update: it feeds
       --model-render-scale, and so .dm-hero__model's width/height, which
       is the box <model-viewer> sizes its WebGL drawing buffer from. Every
       change therefore reallocates that buffer (plus its MSAA/depth
       attachments and model-viewer's second presentation canvas) and
       forces a full re-render, synchronously, on the main thread.

       sizeHeroes() runs four or more times during an ordinary load —
       inline, document.fonts.ready, window.load, and once per nav
       ResizeObserver notification — and on a window at or above the
       canvas's own 2.006 aspect ratio (the 2560x1440 reference display)
       every one of those solves is clamped to exactly 1, so the buffer is
       never resized and none of this is visible. Below that ratio the fit
       is a real number that moves between solves, and each move was
       another reallocation. Skipping writes that don't change the
       rendered size is what keeps that to the times it's genuinely
       needed; 0.001 of fit is well under a pixel of model box at any
       viewport this runs at. */
    if (Math.abs(fit - lastStageFit) > 0.001) {
      lastStageFit = fit;
      dmStage.style.setProperty("--stage-fit", `${fit}`);
    }

    /* 1266 canvas units at the combined scale — the canvas's own aspect,
       so the section's box still frames the composition it contains —
       PLUS the nav band this hero reclaims. .dm-hero is pulled up by
       margin-top: -var(--nav-h) and .dm-hero__stage pushed back down by
       the same amount, so the canvas still starts one nav-height into the
       section; without adding that height back here the box would end one
       nav-height early and .dm-hero's overflow: hidden would slice the
       bottom off the character — a hard horizontal cut straight through
       the shoulders, instead of the mask's fade into the page. */
    dmHero.style.height = `${STAGE_HEIGHT * stageScale * fit + syncNavHeight()}px`;
  };

  /* The About hero is the whole page above the footer. Unlike the three
     above it never needs solveFit: nothing inside it is measured against
     its own content — every piece is placed as a percentage of this box
     and sized off --u (see .about-hero) — so all this has to do is hand
     CSS the real space below the nav.

     Worth doing in JS anyway rather than leaving the stylesheet's
     calc(100vh - var(--nav-h)) fallback to it: on a mobile browser 100vh
     is the address-bar-less height, which is taller than what is
     actually on screen, and this section is supposed to be exactly one
     screenful. window.innerHeight is the honest number. */
  const aboutHero = document.querySelector(".about-hero");

  const sizeAboutHero = () => {
    if (!aboutHero) return;
    aboutHero.style.setProperty("--about-h", availableBelowNav() + "px");
  };

  if (hero || csHero || dmHero || aboutHero) {
    const sizeHeroes = () => {
      /* first: the nav's height feeds main's padding, which moves every
         hero's top edge. Solving a hero against a stale offset would be
         solving against the previous window. */
      syncNavHeight();
      sizeHomepageHero();
      sizeCaseStudyHero();
      sizePlayHero();
      sizeAboutHero();
    };

    /* Several of the triggers below routinely fire in the SAME frame as
       each other — the webfont landing resolves document.fonts.ready and
       reflows the nav (waking its ResizeObserver) at once, and on a warm
       load window.load follows a frame or two later. Each full pass
       forces layout on three heroes and can resize the Play page's WebGL
       buffer, so running one per event meant doing that work three or
       four times over in a few milliseconds. Coalescing onto a single
       animation frame collapses a burst into one solve, and gives a
       resize drag one pass per frame instead of one per event. The first
       call stays synchronous so the heroes are sized before first paint
       rather than a frame after it. */
    let pending = 0;
    const scheduleSizeHeroes = () => {
      if (pending) return;
      pending = requestAnimationFrame(() => {
        pending = 0;
        sizeHeroes();
      });
    };

    sizeHeroes();
    window.addEventListener("resize", scheduleSizeHeroes);
    // the laptop video and the 3D model settle after this fires
    window.addEventListener("load", scheduleSizeHeroes);

    /* FS Mondwest swapping in is the big one. Every hero here is measured
       through a title set in it, and the fallback serif's metrics are
       different enough that solving before the swap lands the Play page's
       buttons ~90px below the fold and then leaves them there — `load`
       does NOT wait for a webfont. */
    if (document.fonts && document.fonts.ready) {
      document.fonts.ready.then(scheduleSizeHeroes);
    }

    // the nav reflows on its own schedule too — a font swap, or the
    // hamburger dropdown opening — and none of that raises a window
    // resize event, so the listeners above would miss it
    if (navWrap && "ResizeObserver" in window) {
      new ResizeObserver(scheduleSizeHeroes).observe(navWrap);
    }

    /* scramble-text.js pins its title's height for the 1.5s it animates,
       so a solve landing mid-animation measures the resolved layout
       rather than a line-count that random glyphs happened to produce
       (see the comment there). It fires this when it releases the pin —
       worth a final solve because the height it pinned was whatever the
       title measured when the animation STARTED, which on a cold load can
       still be the pre-swap fallback font. */
    document.addEventListener("scramble:done", scheduleSizeHeroes);
  }

  /* ---------- homepage case studies: sticky sidebar, centered in the
     viewport ----------
     .case-studies__side is CSS position: sticky + height: 100vh with its
     content flex-centered inside, so once pinned it sits at the
     viewport's vertical middle instead of hugging the top edge (see
     .case-studies__side). --side-max-h caps that 100vh box at
     .project-grid's real rendered height — measured here since pure CSS
     can't know it — so a short card list / tall viewport can't stretch
     the sidebar (and the row around it) taller than the list itself.

     The sidebar's own CSS margin-top (a small fixed value) is what keeps
     it near the top of the section — it needs to already be visible the
     moment you scroll into the section, not pushed down out of view
     while waiting to pin, so this only measures the height cap and
     leaves that margin alone. */
  const projectGrid = document.querySelector(".project-grid");
  const caseStudiesSide = document.querySelector(".case-studies__side");
  const desktopLayout = window.matchMedia("(min-width: 901px)");

  /* Declared out here rather than inside the guard below because
     filtering also changes .project-grid's height, and the cap has to
     follow it — left at the unfiltered list's height, this sidebar holds
     the whole row open at a full viewport around a one-card list. */
  const syncCaseStudiesSticky = () => {
    if (!projectGrid || !caseStudiesSide) return;

    if (!desktopLayout.matches) {
      // mobile stacks this column statically — let its own CSS
      // (height: auto) take over instead
      caseStudiesSide.style.removeProperty("--side-max-h");
      return;
    }

    const gridHeight = projectGrid.getBoundingClientRect().height;

    /* The cap must not drop below what the sidebar itself needs. Filtered
       down to a single card the list can be shorter than the heading,
       pills and their 34vh of bottom padding put together, and capping to
       the list there would squeeze that content out of a box smaller than
       it is. Measured rather than assumed: the padding is viewport-based,
       so the number moves with the screen. */
    caseStudiesSide.style.height = "auto";
    const naturalHeight = caseStudiesSide.getBoundingClientRect().height;
    caseStudiesSide.style.removeProperty("height");

    caseStudiesSide.style.setProperty(
      "--side-max-h",
      `${Math.max(gridHeight, naturalHeight)}px`
    );
  };

  if (projectGrid && caseStudiesSide) {
    syncCaseStudiesSticky();
    window.addEventListener("resize", syncCaseStudiesSticky);
    window.addEventListener("load", syncCaseStudiesSticky);
  }

  /* ---------- mobile nav toggle ---------- */
  const navToggle = document.getElementById("navToggle");
  const navLinks = document.getElementById("navLinks");

  if (navToggle && navLinks) {
    navToggle.addEventListener("click", () => {
      const isOpen = navLinks.classList.toggle("is-open");
      navToggle.setAttribute("aria-expanded", String(isOpen));
    });

    navLinks.querySelectorAll("a").forEach((link) => {
      link.addEventListener("click", () => {
        navLinks.classList.remove("is-open");
        navToggle.setAttribute("aria-expanded", "false");
      });
    });
  }

  /* ---------- scroll reveal ---------- */
  const revealEls = document.querySelectorAll(".reveal");
  const prefersReduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;

  // a project card's image flip-in (rotateY(-15deg) -> 0deg, see the CSS
  // comment on .project-card__media.is-flipping-in) is meant to start on
  // the exact same frame as the card's own opacity fade — it used to run
  // off a second, separate IntersectionObserver with an extra artificial
  // delay tacked on to keep it from finishing invisibly fast, but two
  // independent observers (even with matching threshold/rootMargin) can
  // still land in different callback batches, so the two animations
  // visibly drifted apart. Called from inside the same reveal callback
  // below instead, so both trigger in the same synchronous tick.
  // Any element carrying .is-flipping-in inside a revealed block flips, not
  // just a project card's media: the Play page's motion design tiles use
  // the same entrance (.dm-flip in style.css).
  const startCardFlip = (card) => {
    const media = card.querySelector(".is-flipping-in");
    if (!media) return;

    media.classList.replace("is-flipping-in", "is-flipped-in");

    // once the rotateY(-15deg) -> rotateY(0deg) animation lands, drop the
    // class entirely so the element falls back to .project-card__media's
    // plain (fast) hover-tilt transition for every mousemove from here on
    // — see that same CSS comment for why this can't just stay on
    // .reveal/.is-visible, which never gets removed once added
    const onTransitionEnd = (event) => {
      if (event.propertyName !== "transform") return;
      media.classList.remove("is-flipped-in");
      media.removeEventListener("transitionend", onTransitionEnd);
    };

    media.addEventListener("transitionend", onTransitionEnd);
  };

  if (revealEls.length) {
    if (prefersReduced || !("IntersectionObserver" in window)) {
      revealEls.forEach((el) => {
        el.classList.add("is-visible");
        el.querySelectorAll(".is-flipping-in").forEach((media) =>
          media.classList.remove("is-flipping-in")
        );
      });
    } else {
      const observer = new IntersectionObserver(
        (entries) => {
          entries.forEach((entry) => {
            if (entry.isIntersecting) {
              entry.target.classList.add("is-visible");
              startCardFlip(entry.target);
              observer.unobserve(entry.target);
            }
          });
        },
        { threshold: 0.12, rootMargin: "0px 0px -40px 0px" }
      );

      revealEls.forEach((el) => observer.observe(el));
    }
  }

  /* ---------- in-view animations: only animate what is on screen ----------
     Two things on the site run infinite CSS animations: Ground FX's
     photo marquee (.cs-marquee) and Aira's swaying hero card
     (.cs-hero__card). Left alone, the browser keeps ticking and
     compositing them for the whole life of the page — including the
     ~90% of a long case study where they are nowhere near the
     viewport, and including while the tab is in the background.

     So both ship PAUSED in the CSS, and this adds .is-running only
     when two things are true: the element intersects the viewport, and
     the tab is visible. Any element that wants this contract just
     carries data-inview-anim and pauses its own animation by default
     — no per-feature wiring here. The rootMargin starts it a little
     before it arrives so it is never caught standing still on entry,
     and prefers-reduced-motion never starts anything at all (each
     feature's CSS says what it does instead). */
  const inViewAnims = document.querySelectorAll("[data-inview-anim]");

  if (inViewAnims.length && !prefersReduced && "IntersectionObserver" in window) {
    // an element is animated only when it is BOTH on screen and in a
    // visible tab — tracked per element so the visibilitychange handler
    // below can restore exactly the ones that were running
    const onScreen = new Set();

    const sync = () => {
      const awake = !document.hidden;
      inViewAnims.forEach((el) => {
        el.classList.toggle("is-running", awake && onScreen.has(el));
      });
    };

    const animObserver = new IntersectionObserver(
      (entries) => {
        entries.forEach((entry) => {
          if (entry.isIntersecting) onScreen.add(entry.target);
          else onScreen.delete(entry.target);
        });
        sync();
      },
      { rootMargin: "200px 0px" }
    );

    inViewAnims.forEach((el) => animObserver.observe(el));
    document.addEventListener("visibilitychange", sync);
  }

  /* ---------- lazy-load in-view videos ----------
     Case-study demo videos use data-src instead of src, so nothing
     downloads until the clip is actually about to be seen. A poster
     image (see markup) fills the space in the meantime. Once loaded,
     the clip also pauses when scrolled out of view and resumes when
     scrolled back in, so only what's on screen is ever decoding. */
  /* The homepage laptop is a VP9 WebM with an alpha channel, and Safari
     (macOS and every iOS browser, since they're all WebKit underneath)
     can't render WebM transparency — it shows a box behind the laptop or
     doesn't play at all. Swap it for an animated WebP of the same clip
     there, which WebKit does draw with real transparency. Runs before
     the lazy loader below so that never picks the <video> up.
     "Chrome/" also matches Edge and Opera on desktop; iOS Chrome
     identifies itself as CriOS, so it correctly gets the WebP. */
  const heroComputer = document.querySelector("video.hero__computer");
  const isWebKitOnly =
    /AppleWebKit/.test(navigator.userAgent) &&
    !/Chrome\/|Chromium\//.test(navigator.userAgent);

  if (heroComputer && isWebKitOnly) {
    const img = document.createElement("img");
    img.className = heroComputer.className;
    img.src = heroComputer.dataset.src.replace(/\.webm$/, ".webp");
    img.alt = heroComputer.getAttribute("aria-label") || "";
    img.width = 1080;
    img.height = 600;
    img.decoding = "async";
    heroComputer.replaceWith(img);
  }

  const lazyVideos = document.querySelectorAll("video[data-src]");

  if (lazyVideos.length) {
    if (!("IntersectionObserver" in window)) {
      lazyVideos.forEach((video) => {
        video.src = video.dataset.src;
        video.load();
        video.play().catch(() => {});
      });
    } else {
      const videoObserver = new IntersectionObserver(
        (entries) => {
          entries.forEach((entry) => {
            const video = entry.target;

            if (entry.isIntersecting) {
              if (!video.src) {
                video.src = video.dataset.src;
                video.load();
              }
              video.play().catch(() => {});
            } else {
              video.pause();
            }
          });
        },
        { rootMargin: "200px 0px" }
      );

      lazyVideos.forEach((video) => videoObserver.observe(video));
    }
  }

  /* ---------- sound toggle for a video with audio ----------
     The clip autoplays muted (browsers block unmuted autoplay); the
     button beside it flips muted. Clicking is a user gesture, so play()
     is allowed with sound if the clip happened to be paused. */
  document.querySelectorAll("[data-sound-toggle]").forEach((btn) => {
    const video = btn.parentElement.querySelector("video");
    if (!video) return;

    btn.addEventListener("click", () => {
      video.muted = !video.muted;
      if (!video.src && video.dataset.src) {
        video.src = video.dataset.src;
        video.load();
      }
      if (!video.muted) video.play().catch(() => {});
      btn.textContent = video.muted ? "Sound on" : "Sound off";
      btn.setAttribute("aria-pressed", String(!video.muted));
    });
  });

  /* ---------- project filtering ---------- */
  const filterPills = document.querySelectorAll(".filter-pill");
  const projectCards = document.querySelectorAll(".project-card");

  if (filterPills.length && projectCards.length) {
    filterPills.forEach((pill) => {
      pill.addEventListener("click", () => {
        filterPills.forEach((p) => p.classList.remove("is-active"));
        pill.classList.add("is-active");

        const filter = pill.dataset.filter;

        projectCards.forEach((card) => {
          // a card can belong to more than one category (comma-separated,
          // e.g. Ground FX is both "marketing" and "event-coordination")
          const categories = card.dataset.category.split(",").map((c) => c.trim());
          const match = filter === "all" || categories.includes(filter);
          card.style.display = match ? "" : "none";
        });

        /* The list just changed height, so the sticky column's cap is
           stale — without this it keeps the row open at the unfiltered
           height and the cards sit in a column of empty space. */
        syncCaseStudiesSticky();

        /* The matches close up at the top of the list, so a visitor who
           had scrolled down into it was left looking at the empty space
           below them. Bring the list's top back into view — but only when
           it is already above the screen: on a phone the pills sit above
           the list, and pulling the page down to them would be a jump
           nobody asked for. Instant under reduced motion. */
        const section = projectGrid && projectGrid.closest("section");
        if (section && section.getBoundingClientRect().top < 0) {
          window.scrollTo({
            top: section.getBoundingClientRect().top + window.scrollY,
            behavior: prefersReduced ? "auto" : "smooth",
          });
        }
      });
    });
  }

  /* ---------- project card image tilt ----------
     Replaces the old translateY-lift/image-zoom hover with a
     mouse-tracked 3D tilt — scoped to .project-card__media itself
     (listeners live on the media box, not the whole card link), so it
     never touches the tag row/title/paragraph below it. The rotate is
     applied to .project-card__media, not the img inside it — that way
     the rounded corners tilt as one rigid object along with the
     picture, instead of the image swimming around inside a flat,
     static rounded window (which also used to let the placeholder
     background show through at the edges). The CSS transition on
     .project-card__media stays on for every frame here (never toggled
     off) — that constant easing is what makes the tilt glide in/out
     instead of snapping straight to the cursor's angle the instant the
     pointer enters. Reuses prefersReduced from the scroll-reveal block
     above to skip the tilt entirely for reduced-motion users, leaving
     the image static.

     Guarded against the entrance flip above: is-flipping-in/
     is-flipped-in both set .project-card__media's own inline transform
     via that 1.1s CSS transition, and inline style always wins over a
     CSS rule — so if the cursor happened to already be sitting on a
     card (or wanders onto one) while its flip is still running,
     mouseenter/mousemove writing a new inline transform on every event
     would hijack the in-flight animation toward the tiny hover-tilt
     angle instead of letting it finish its sweep to rotateY(0deg),
     which reads as the card jerking to a stop mid-flip. Skipping tilt
     application while either class is present leaves the flip's own
     transition alone to finish untouched; hover resumes normally the
     moment the classes are stripped (see startCardFlip above). */
  const mapRange = (value, minA, maxA, minB, maxB) =>
    minB + ((value - minA) * (maxB - minB)) / (maxA - minA);

  // a function rather than an inline loop so the resume overlay below can
  // give its sheet the same tilt when it builds it
  const attachTilt = (media) => {
    const isFlipping = () =>
      media.classList.contains("is-flipping-in") || media.classList.contains("is-flipped-in");

    const applyTilt = (clientX, clientY) => {
      const rect = media.getBoundingClientRect();
      const rotateY = mapRange(clientX - rect.left, 0, rect.width, -10, 10);
      const rotateX = mapRange(clientY - rect.top, 0, rect.height, 10, -10);

      media.style.transform = `rotateX(${rotateX}deg) rotateY(${rotateY}deg)`;
    };

    media.addEventListener("mouseenter", (event) => {
      if (isFlipping()) return;
      applyTilt(event.clientX, event.clientY);
    });

    media.addEventListener("mousemove", (event) => {
      if (isFlipping()) return;
      applyTilt(event.clientX, event.clientY);
    });

    media.addEventListener("mouseleave", () => {
      media.style.transform = "";
    });
  };

  if (!prefersReduced) {
    // .about-tilt: the About page's posters and screenshots, which flip in
    // off a CSS animation instead (see that rule) and so never carry
    // these classes, making isFlipping() a no-op for them
    document.querySelectorAll(".project-card__media, .about-tilt").forEach(attachTilt);
  }

  /* ---------- resume overlay ----------
     The nav's Resume link opens the resume over the current page instead
     of a PDF in a new tab. The sheet behaves like a project card's image:
     it flips in from rotateY(-15deg) as it fades up (startCardFlip, the
     same .is-flipping-in -> .is-flipped-in swap), then tilts toward the
     pointer (attachTilt) and lifts its shadow on hover.

     The sheet is an image of the PDF (assets/images/resume.webp), not the
     PDF in an iframe: mouse events stop reaching the page over an iframe,
     so a tilted one would freeze at whatever angle the cursor left it,
     and iOS draws PDFs in iframes poorly. "Open PDF" keeps the real file,
     links and all, one click away. Re-export resume.webp whenever
     resume.pdf changes.

     The link keeps its PDF href, so the overlay is only an enhancement:
     without JS, and on a Ctrl/Cmd/middle click, it still opens the file.

     A <dialog> opened with showModal() gets focus trapping, Escape and
     focus return to the link for free. The catch is the top layer: it
     paints above everything, including the custom cursor ring, so the
     ring moves inside the dialog while it is open and back out after. */
  const resumeLinks = Array.from(document.querySelectorAll('a[href*="resume.pdf"]'));

  if (resumeLinks.length && typeof HTMLDialogElement === "function") {
    const pdfHref = resumeLinks[0].getAttribute("href");
    // the same relative depth as the PDF: assets/resume.pdf -> assets/images/resume.webp
    const imageSrc = pdfHref.replace(/resume\.pdf.*$/, "images/resume.webp");

    const dialog = document.createElement("dialog");
    dialog.className = "resume-overlay";
    dialog.setAttribute("aria-label", "Resume");
    // the eased wheel scroll above leaves this alone, so a resume taller
    // than the window scrolls natively inside the overlay
    dialog.setAttribute("data-native-scroll", "");
    dialog.innerHTML = `
      <div class="resume-overlay__bar">
        <a class="btn resume-overlay__btn" href="${pdfHref}" target="_blank" rel="noopener">
          Open PDF <span aria-hidden="true">&#8599;</span>
        </a>
        <button class="btn resume-overlay__btn" type="button" data-resume-close>
          Close <span aria-hidden="true">&#10005;</span>
        </button>
      </div>
      <div class="resume-overlay__stage">
        <div class="resume-overlay__sheet">
          <img alt="Jaydon Wang's resume: education at the University of Waterloo, projects at UW CUBE and Socratica, experience at Discount Pool Supply and the UW Faculty of Environment, and skills." decoding="async" />
        </div>
      </div>`;
    document.body.appendChild(dialog);

    const sheet = dialog.querySelector(".resume-overlay__sheet");
    const img = sheet.querySelector("img");
    if (!prefersReduced) attachTilt(sheet);

    // fetched on first intent (hover, focus or click), not on page load
    const loadImage = () => {
      if (!img.getAttribute("src")) img.src = imageSrc;
    };

    let ringHome = null;
    let closeTimer = 0;

    const open = () => {
      loadImage();
      clearTimeout(closeTimer);
      dialog.classList.remove("is-open", "is-closing");

      const ring = document.querySelector(".cursor-ring");
      if (ring && !dialog.contains(ring)) {
        ringHome = ring.parentNode;
        dialog.appendChild(ring);
      }

      // back to the flip's starting angle, clearing any tilt left over
      // from the last time it was open
      sheet.style.transform = "";
      sheet.classList.remove("is-flipped-in", "is-shown");
      if (!prefersReduced) sheet.classList.add("is-flipping-in");

      document.documentElement.classList.add("is-resume-open");
      if (!dialog.open) dialog.showModal();

      // commit the starting state before animating away from it
      void sheet.offsetWidth;
      dialog.classList.add("is-open");

      // a fresh visit can still be fetching the image; flipping an empty
      // sheet would spend the animation on nothing, so it waits for the
      // decode, but never more than a second
      const ready = img.decode ? img.decode().catch(() => {}) : Promise.resolve();
      Promise.race([ready, new Promise((r) => setTimeout(r, 1000))]).then(() => {
        if (!dialog.classList.contains("is-open")) return;
        sheet.classList.add("is-shown");
        startCardFlip(dialog);
      });
    };

    const finishClose = () => {
      if (dialog.open) dialog.close();
      dialog.classList.remove("is-closing");
      document.documentElement.classList.remove("is-resume-open");

      const ring = dialog.querySelector(".cursor-ring");
      if (ring && ringHome) ringHome.appendChild(ring);
    };

    const close = () => {
      if (!dialog.open || dialog.classList.contains("is-closing")) return;
      dialog.classList.remove("is-open");
      dialog.classList.add("is-closing");
      // matches .resume-overlay's opacity transition
      closeTimer = setTimeout(finishClose, prefersReduced ? 0 : 250);
    };

    resumeLinks.forEach((link) => {
      link.addEventListener("pointerenter", loadImage);
      link.addEventListener("focus", loadImage);
      link.addEventListener("click", (event) => {
        // a modified or middle click still means "open the file"
        if (event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
        event.preventDefault();
        open();
      });
    });

    dialog.querySelector("[data-resume-close]").addEventListener("click", close);

    // Escape: run the fade-out instead of the dialog's instant close
    dialog.addEventListener("cancel", (event) => {
      event.preventDefault();
      close();
    });

    // a click anywhere that isn't the sheet or a button closes it, the
    // way clicking off a lightbox does
    dialog.addEventListener("click", (event) => {
      if (event.target.closest(".resume-overlay__sheet, .resume-overlay__btn")) return;
      close();
    });
  }

  /* ---------- marquee pause toggle ----------
     A [data-marquee-toggle] button stops and restarts the marquee named by
     its aria-controls. It only adds .is-stopped, which pauses the track in
     CSS on top of whatever the in-view observer is doing with .is-running,
     so scrolling away and back never quietly restarts a strip the visitor
     stopped. The label says what a press will do next. */
  document.querySelectorAll("[data-marquee-toggle]").forEach((button) => {
    const marquee = document.getElementById(button.getAttribute("aria-controls"));
    const text = button.querySelector(".dm-process__toggle-text");
    if (!marquee) return;

    button.addEventListener("click", () => {
      const stopped = marquee.classList.toggle("is-stopped");
      button.classList.toggle("is-stopped", stopped);
      if (text) text.textContent = stopped ? "Play" : "Pause";
    });
  });

  /* ---------- digital media: motion design tag filter ----------
     Same click-a-pill-to-filter interaction as the homepage's case-study
     filters above, but a tile here can carry more than one tag (data-tags,
     comma-separated) since a single video can demonstrate several skills
     at once — so this can't reuse that block's exact-match logic and gets
     its own small handler instead. */
  document.querySelectorAll("[data-media-filter-group]").forEach((group) => {
    const pills = group.querySelectorAll("[data-media-filter]");
    const section = group.closest("section");
    // grid items are either a bare .cs-square (placeholder tiles) or a
    // .dm-media-item wrapper around a .cs-square + its title/tag caption —
    // select every direct child either way, then find the tagged square
    // inside each one when it's time to read its tags.
    const tiles = section ? section.querySelectorAll(".dm-media-grid > *") : [];
    if (!pills.length || !tiles.length) return;

    pills.forEach((pill) => {
      pill.addEventListener("click", () => {
        pills.forEach((p) => p.classList.remove("is-active"));
        pill.classList.add("is-active");

        const filter = pill.dataset.mediaFilter;

        tiles.forEach((tile) => {
          const square = tile.matches(".cs-square") ? tile : tile.querySelector(".cs-square");
          const tags = (square?.dataset.tags || "").split(",").map((t) => t.trim()).filter(Boolean);
          const match = filter === "all" || tags.includes(filter);
          tile.style.display = match ? "" : "none";
        });
      });
    });
  });

  /* ---------- click-to-play video tiles (e.g. Marketing: Social media campaigns) ----------
     Each [data-yt-id] tile starts as a plain thumbnail + play button; nothing YouTube-
     related loads until it's clicked, at which point the thumbnail is swapped for a
     real embedded player so the video plays inline instead of opening a new tab. */
  document.querySelectorAll(".cs-video-tile[data-yt-id]").forEach((tile) => {
    const trigger = tile.querySelector(".cs-video-tile__trigger");
    if (!trigger) return;

    const id = tile.dataset.ytId;

    /* loop needs playlist=<same id>: YouTube loops a PLAYLIST, and a bare
       loop=1 on a single video does nothing. mute=1 is not a style choice
       either — an unmuted autoplay is blocked outright by every browser. */
    const embed = (auto) => {
      const params = auto
        ? `autoplay=1&mute=1&loop=1&playlist=${id}&playsinline=1&rel=0`
        : "autoplay=1&rel=0";
      const iframe = document.createElement("iframe");
      iframe.src = `https://www.youtube-nocookie.com/embed/${id}?${params}`;
      iframe.title = trigger.getAttribute("aria-label") || "YouTube video";
      iframe.allow = "accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture";
      iframe.allowFullscreen = true;
      tile.replaceChildren(iframe);
    };

    trigger.addEventListener("click", () => embed(false));

    /* [data-yt-autoplay] builds its player when the tile is reached rather
       than when it is clicked, and starts it muted and looping. The page
       still pays nothing for YouTube up front, which is the point of the
       thumbnail-first approach above — the trigger is just scroll instead
       of a click. Reduced motion opts out and keeps the click-to-play
       thumbnail: a video that starts itself is the exact thing that
       preference is asking not to happen. */
    if (
      tile.hasAttribute("data-yt-autoplay") &&
      !prefersReduced &&
      "IntersectionObserver" in window
    ) {
      const watcher = new IntersectionObserver(
        (entries) => {
          if (!entries.some((entry) => entry.isIntersecting)) return;
          watcher.disconnect();
          embed(true);
        },
        { rootMargin: "200px" }
      );
      watcher.observe(tile);
    }
  });

  /* ---------- toggle panel groups (e.g. Process: Final prototype / Rough draft, Design
     validation: Option A / Option B) ----------
     A [data-cs-toggle] pill group switches every matching [data-cs-toggle-panel] found
     anywhere in its parent, matched by [data-cs-toggle-target] — not just the toggle's
     next sibling, so one Option A/B click can drive both the screenshot frame AND a
     separate set of quote panels living alongside it.

     The parent is the default scope because it is right for a group that sits in the
     same box as everything it drives (Design validation's .cs-validation-lower). The
     eShop's Game details toggle does not: it lives in a .cs-split's media column while
     one of its panels is the copy in the body column, and the toggle cannot simply move
     up to the .cs-split, which is a two-column grid that would take it as a third item.
     That case marks the shared ancestor with [data-cs-toggle-scope] instead. */
  document.querySelectorAll("[data-cs-toggle]").forEach((group) => {
    const buttons = group.querySelectorAll("[data-cs-toggle-target]");
    const scope = group.closest("[data-cs-toggle-scope]") || group.parentElement;
    if (!scope) return;

    buttons.forEach((btn) => {
      btn.addEventListener("click", () => {
        const target = btn.dataset.csToggleTarget;
        buttons.forEach((b) => b.classList.toggle("is-active", b === btn));
        scope.querySelectorAll("[data-cs-toggle-panel]").forEach((panel) => {
          panel.classList.toggle("is-active", panel.dataset.csTogglePanel === target);
        });
      });
    });
  });

  /* ---------- case study: table of contents ----------
     The <aside class="cs-toc"> ships empty and hidden from the HTML; the
     list is built here from the sections themselves, so the three case
     studies share one implementation and adding or renaming a section
     never needs a second edit. Every content section already carries a
     semantic id and opens with an <h2 class="cs-heading">, which is all
     the information a contents list needs.

     Two deliberate scoping choices in the query below:
       - `.cs-layout__body > section[id]` and not `section[id]`, because
         `main` itself is `id="top"` and the footer has its own h2.
       - `h2.cs-heading` and not `h2`, for the same reason — the footer's
         "Let's c*nnect!" is a bare h2 and would otherwise turn up as an
         entry pointing at nothing.

     The links are plain <a href="#id">. Scrolling is already handled by
     `html { scroll-behavior: smooth }` in style.css, exactly as it is for
     .cs-jump__links, so there is no click handler here and the list still
     navigates if the rest of this block ever throws. */
  const toc = document.querySelector(".cs-toc");
  if (toc) {
    const sections = Array.prototype.slice
      .call(document.querySelectorAll(".cs-layout__body > section[id]"))
      // "Next project" is onward navigation to a different case study,
      // not a part of this one — listing it in the contents of THIS page
      // would be a link that leaves.
      .filter((section) => section.id !== "next-project")
      .filter((section) => section.querySelector("h2.cs-heading"));

    if (sections.length > 1) {
      const labelFor = (section) =>
        section.dataset.toc ||
        section.querySelector("h2.cs-heading").textContent.trim();

      const panelId = "csTocPanel";

      const toggle = document.createElement("button");
      toggle.type = "button";
      toggle.className = "cs-toc__toggle";
      toggle.setAttribute("aria-expanded", "false");
      toggle.setAttribute("aria-controls", panelId);
      toggle.innerHTML =
        '<span class="cs-toc__toggle-label">Contents</span>' +
        '<span class="cs-toc__toggle-current"></span>' +
        '<svg class="cs-toc__chev" width="14" height="14" viewBox="0 0 24 24" fill="none" ' +
        'stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" ' +
        'aria-hidden="true"><path d="m6 9 6 6 6-6"/></svg>';

      const panel = document.createElement("div");
      panel.className = "cs-toc__panel";
      panel.id = panelId;

      const title = document.createElement("p");
      title.className = "cs-toc__title";
      title.textContent = "Table of contents";

      const list = document.createElement("nav");
      list.className = "cs-toc__list";
      // main.js's eased-wheel handler calls preventDefault on every wheel
      // event that is not inside a [data-native-scroll] subtree (see that
      // listener above). Without this attribute, wheeling over a contents
      // list tall enough to have its own scrollbar would scroll the page
      // and leave the list stuck.
      list.setAttribute("data-native-scroll", "");

      const ol = document.createElement("ol");
      const links = sections.map((section) => {
        const li = document.createElement("li");
        const a = document.createElement("a");
        a.className = "cs-toc__link";
        a.href = "#" + section.id;
        a.textContent = labelFor(section);
        li.appendChild(a);
        ol.appendChild(li);
        return a;
      });

      /* "Go back up" — what the floating .cs-top button in the
         bottom-right corner used to do. Same anchor it used (#top, on
         <main>), so the browser's own fragment navigation plus
         scroll-behavior: smooth still does the work and it keeps
         functioning if the rest of this block throws.

         Appended to the panel rather than to `ol`, for two reasons: it
         is not a section of the case study and has no business in a
         list of them, and `links` below is index-matched to `sections`
         by the scroll spy — an extra entry in that array would offset
         every highlight after it. */
      const toTop = document.createElement("a");
      toTop.className = "cs-toc__top";
      toTop.href = "#top";
      toTop.textContent = "Go back up";

      list.appendChild(ol);
      panel.appendChild(title);
      panel.appendChild(list);
      panel.appendChild(toTop);
      toc.appendChild(toggle);
      toc.appendChild(panel);
      toc.removeAttribute("hidden");

      const current = toggle.querySelector(".cs-toc__toggle-current");

      /* ---- which entry is highlighted ----
         A second, separate IntersectionObserver: the reveal observer
         above unobserves each element the first time it fires, so it can
         never report a section leaving or re-entering and cannot be
         reused for this.

         rootMargin shrinks the viewport to a band across its upper
         middle — ignore the top 15% (a section that has only just poked
         into view is not what you are reading yet) and the bottom 60%
         (nor is one still well below the fold). Whichever sections
         overlap that band, the FIRST in document order wins, which keeps
         the highlight moving strictly downward as you scroll instead of
         jumping ahead on a tall section.

         When the band is empty — the gap between two sections, or the
         very top and bottom of the page — the last known entry stays
         lit rather than clearing, so the card never flickers to nothing. */
      const visible = new Set();
      let activeIndex = -1;

      const setActive = (index) => {
        if (index === activeIndex || index < 0) return;
        if (activeIndex >= 0) {
          links[activeIndex].classList.remove("is-active");
          links[activeIndex].removeAttribute("aria-current");
        }
        activeIndex = index;
        links[index].classList.add("is-active");
        links[index].setAttribute("aria-current", "true");
        current.textContent = links[index].textContent;
      };

      if ("IntersectionObserver" in window) {
        const spy = new IntersectionObserver(
          (entries) => {
            entries.forEach((entry) => {
              if (entry.isIntersecting) visible.add(entry.target);
              else visible.delete(entry.target);
            });
            for (let i = 0; i < sections.length; i++) {
              if (visible.has(sections[i])) {
                setActive(i);
                break;
              }
            }
          },
          { rootMargin: "-15% 0px -60% 0px", threshold: 0 }
        );
        sections.forEach((section) => spy.observe(section));
      }

      // first paint, before any scrolling has happened
      setActive(0);

      /* ---- collapsed bar (below 75em) ----
         Same open/close contract as the mobile nav dropdown above:
         .is-open on the container, aria-expanded mirrored on the button,
         and any link click closes it. The extra Escape and outside-click
         handlers are here because this panel, unlike the nav, sits over
         the article the reader is trying to get back to. */
      const setOpen = (open) => {
        toc.classList.toggle("is-open", open);
        toggle.setAttribute("aria-expanded", String(open));
      };

      toggle.addEventListener("click", () => {
        setOpen(!toc.classList.contains("is-open"));
      });

      links.forEach((link) => {
        link.addEventListener("click", () => setOpen(false));
      });

      // same contract as the entries above: using the bar dismisses it
      toTop.addEventListener("click", () => setOpen(false));

      document.addEventListener("keydown", (e) => {
        if (e.key === "Escape" && toc.classList.contains("is-open")) {
          setOpen(false);
          toggle.focus();
        }
      });

      document.addEventListener("click", (e) => {
        if (toc.classList.contains("is-open") && !toc.contains(e.target)) {
          setOpen(false);
        }
      });

      /* Below the breakpoint the bar is fixed to the top of the screen,
         so on the first screen it would sit across the case study's
         title. Same threshold as .cs-top for the same reason: a control
         that navigates INTO the page has no job until you have started
         reading it. Above the breakpoint the class is inert — the card
         is a sticky column and is always visible. */
      const syncPastHero = () => {
        toc.classList.toggle(
          "is-past-hero",
          window.scrollY > window.innerHeight * 0.9
        );
      };
      syncPastHero();
      window.addEventListener("scroll", syncPastHero, { passive: true });
      window.addEventListener("resize", syncPastHero);
    }
  }

  /* ---------- inventory board ----------
     The board is a fixed capacity — the 84 cells of the 14 x 6 frame it
     was drawn as — holding works that each occupy a rectangle of cells
     (data-w / data-h in the markup). Items can be picked up and moved,
     and a move is only allowed onto cells that are inside the board and
     free, so two works can never overlap and nothing can hang off an
     edge.

     Placement is explicit here rather than left to grid auto-flow: once
     a thing can be dragged it needs a position that can be named, and
     "wherever the browser put it" is not one. The empty slots are laid
     out explicitly too, one per cell of the whole board, and the items
     sit on top of them — much steadier than flowing filler around the
     items and recounting it every time one moves.

     Without JS the markup still renders: the items keep the span rules
     from the stylesheet, the slots flow around them, and the board reads
     exactly as it did before any of this. It just does not move. */
  const inventoryGrid = document.querySelector(".inventory__grid");
  if (inventoryGrid) {
    const CAPACITY = 84;
    const items = Array.from(
      inventoryGrid.querySelectorAll(".inventory__item")
    );

    if (items.length) {
      const ghost = document.createElement("div");
      ghost.className = "inventory__ghost";
      ghost.setAttribute("aria-hidden", "true");
      inventoryGrid.appendChild(ghost);

      /* The board's current shape, and where every item sits in it.
         Positions are 1-based, matching CSS grid's own numbering, so
         they go straight into grid-column/grid-row with no off-by-one
         conversion at either end. */
      let cols = 0;
      let rows = 0;
      const placed = new Map();

      /* Read the column count back from the grid rather than
         re-deriving the breakpoints here: the ladder lives in style.css
         and this must not hold a second, drifting copy of it. */
      const columnCount = () =>
        window
          .getComputedStyle(inventoryGrid)
          .gridTemplateColumns.split(" ")
          .filter(Boolean).length;

      /* An item may never ask for more columns than the board has — the
         same cap the stylesheet applies below 30em. */
      const footprint = (item) => ({
        w: Math.min(Math.max(Number(item.dataset.w) || 1, 1), cols),
        h: Math.max(Number(item.dataset.h) || 1, 1),
      });

      const key = (row, col) => row + ":" + col;

      /* Every cell spoken for, optionally ignoring one item — which is
         what makes "can it go here" answerable for the item currently in
         the air: it must not collide with itself. */
      const occupiedCells = (ignore) => {
        const taken = new Set();
        placed.forEach((pos, item) => {
          if (item === ignore) return;
          for (let r = pos.row; r < pos.row + pos.h; r++) {
            for (let c = pos.col; c < pos.col + pos.w; c++) {
              taken.add(key(r, c));
            }
          }
        });
        return taken;
      };

      /* The whole rule, in one place: inside the board, and every cell
         it would cover is free. */
      const fits = (col, row, w, h, taken) => {
        if (col < 1 || row < 1) return false;
        if (col + w - 1 > cols || row + h - 1 > rows) return false;
        for (let r = row; r < row + h; r++) {
          for (let c = col; c < col + w; c++) {
            if (taken.has(key(r, c))) return false;
          }
        }
        return true;
      };

      const applyPosition = (item) => {
        const pos = placed.get(item);
        item.style.gridColumn = pos.col + " / span " + pos.w;
        item.style.gridRow = pos.row + " / span " + pos.h;
      };

      /* First fit, in markup order. Used for the initial layout and
         again whenever the column count changes — an item sitting at
         column 11 of a 14-wide board has nowhere to be on a 4-wide one,
         so positions cannot survive a breakpoint and are re-derived
         rather than patched. */
      const repack = () => {
        placed.clear();
        items.forEach((item) => {
          const size = footprint(item);
          const taken = occupiedCells(null);
          let spot = null;
          for (let row = 1; row <= rows && !spot; row++) {
            for (let col = 1; col <= cols - size.w + 1; col++) {
              if (fits(col, row, size.w, size.h, taken)) {
                spot = { col: col, row: row, w: size.w, h: size.h };
                break;
              }
            }
          }
          placed.set(item, spot || { col: 1, row: 1, w: size.w, h: size.h });
          applyPosition(item);
        });
      };

      /* One slot per cell of the board, addressed explicitly so the
         items can sit over them. */
      const layoutSlots = () => {
        const wanted = cols * rows;
        let slots = inventoryGrid.querySelectorAll(".inventory__slot");

        for (let i = slots.length; i > wanted; i--) {
          slots[i - 1].remove();
        }
        if (slots.length < wanted) {
          const batch = document.createDocumentFragment();
          for (let i = slots.length; i < wanted; i++) {
            const slot = document.createElement("div");
            slot.className = "inventory__slot";
            batch.appendChild(slot);
          }
          inventoryGrid.insertBefore(batch, ghost);
        }

        slots = inventoryGrid.querySelectorAll(".inventory__slot");
        slots.forEach((slot, i) => {
          slot.style.gridColumn = String((i % cols) + 1);
          slot.style.gridRow = String(Math.floor(i / cols) + 1);
        });
      };

      const syncBoard = () => {
        const next = columnCount();
        if (!next || next === cols) return;
        cols = next;
        rows = Math.ceil(CAPACITY / cols);
        layoutSlots();
        repack();
      };

      /* ---- moving an item ---- */

      /* Cell geometry measured from the live grid rather than recomputed
         from the clamp() in the stylesheet — one source of truth, and it
         stays right through a font load or a browser zoom. */
      const cellMetrics = () => {
        const rect = inventoryGrid.getBoundingClientRect();
        const style = window.getComputedStyle(inventoryGrid);
        const colGap = parseFloat(style.columnGap) || 0;
        const rowGap = parseFloat(style.rowGap) || 0;
        return {
          colGap: colGap,
          rowGap: rowGap,
          tileW: (rect.width - colGap * (cols - 1)) / cols,
          tileH: (rect.height - rowGap * (rows - 1)) / rows,
        };
      };

      const hideGhost = () => {
        ghost.style.display = "none";
        ghost.classList.remove("is-active");
      };

      /* Only ever drawn on a target the item can actually take, so its
         presence is the whole answer — occupied cells and cells off the
         edge both simply get no ghost. */
      const showGhost = (col, row, w, h) => {
        ghost.style.display = "block";
        ghost.style.gridColumn = col + " / span " + w;
        ghost.style.gridRow = row + " / span " + h;
        ghost.classList.add("is-active");
      };

      /* Hands the item back to its transition and keeps it above its
         neighbours until it has arrived. */
      const settle = (item) => {
        item.classList.add("is-settling");
        item.classList.remove("is-dragging");
        item.style.transform = "";
        window.setTimeout(() => item.classList.remove("is-settling"), 320);
      };

      items.forEach((item) => {
        /* An item that is a link still gets a click at the end of a
           drag, and following it would turn every move into a page
           change. Set on drop, cleared on the next press — so a drag that
           ends off the item, where no click arrives, can't eat the next
           real one. */
        let justDragged = false;
        item.addEventListener("click", (event) => {
          if (!justDragged) return;
          justDragged = false;
          event.preventDefault();
        });

        item.addEventListener("pointerdown", (event) => {
          if (event.button > 0) return;
          justDragged = false;
          const origin = placed.get(item);
          if (!origin) return;

          /* preventDefault stops the browser starting its own text or
             image drag, but it also cancels the focus a mousedown would
             normally give — so hand it over explicitly, and picking an
             item up with the mouse leaves the arrow keys pointed at it.
             The ring is kept away by the marker rather than by trusting
             :focus-visible to notice this came from a pointer — it does
             not reliably, and an accent ring around an item you are
             already holding is noise. The first keypress clears it. */
          event.preventDefault();
          item.dataset.pointerFocus = "";
          item.focus();

          const metrics = cellMetrics();
          const itemRect = item.getBoundingClientRect();
          const grabX = event.clientX - itemRect.left;
          const grabY = event.clientY - itemRect.top;
          const taken = occupiedCells(item);
          let target = null;
          let moved = false;

          /* Capture keeps the gesture with the item if the pointer
             outruns it, but it is an optimisation, not the contract:
             the move/up listeners go on the window, so a drag still
             ends correctly if capture is refused or the pointer leaves
             the window entirely. Relying on capture alone is how a
             dragged item gets stuck to the cursor. */
          try {
            item.setPointerCapture(event.pointerId);
          } catch (err) {
            /* no capture available — the window listeners cover it */
          }
          item.classList.add("is-dragging");

          const onMove = (moveEvent) => {
            const dx = moveEvent.clientX - event.clientX;
            const dy = moveEvent.clientY - event.clientY;
            if (!moved && Math.abs(dx) + Math.abs(dy) < 3) return;
            moved = true;
            item.style.transform = "translate(" + dx + "px, " + dy + "px)";

            /* The cell the item's own top-left corner is nearest, which
               is what the user is aiming with — not the pointer's cell,
               which would drop a 3x2 item wherever its middle happened
               to be and feel like it was fighting them. */
            const gridRect = inventoryGrid.getBoundingClientRect();
            const left = moveEvent.clientX - grabX - gridRect.left;
            const top = moveEvent.clientY - grabY - gridRect.top;
            const col =
              Math.round(left / (metrics.tileW + metrics.colGap)) + 1;
            const row =
              Math.round(top / (metrics.tileH + metrics.rowGap)) + 1;

            const inBoard =
              col >= 1 &&
              row >= 1 &&
              col + origin.w - 1 <= cols &&
              row + origin.h - 1 <= rows;

            if (!inBoard) {
              target = null;
              hideGhost();
              return;
            }

            if (!fits(col, row, origin.w, origin.h, taken)) {
              target = null;
              hideGhost();
              return;
            }

            target = { col: col, row: row };
            showGhost(col, row, origin.w, origin.h);
          };

          const onUp = () => {
            window.removeEventListener("pointermove", onMove);
            window.removeEventListener("pointerup", onUp);
            window.removeEventListener("pointercancel", onUp);
            try {
              item.releasePointerCapture(event.pointerId);
            } catch (err) {
              /* never captured, or already released */
            }
            hideGhost();
            justDragged = moved;

            if (target) {
              /* The item is under the pointer; its new cell is wherever
                 the grid puts it. Committing both at once snaps that gap
                 shut in a single frame, which is the jolt you feel on
                 drop. So: measure where it is, move it, measure where it
                 landed, put the difference back as a transform — the
                 item has not visibly moved — and then let the transition
                 carry it in. Same destination, no jump. */
              const from = item.getBoundingClientRect();
              placed.set(item, {
                col: target.col,
                row: target.row,
                w: origin.w,
                h: origin.h,
              });
              applyPosition(item);
              item.style.transform = "";
              const to = item.getBoundingClientRect();
              item.style.transform =
                "translate(" +
                (from.left - to.left) +
                "px, " +
                (from.top - to.top) +
                "px)";
              /* read back the layout so that offset is the animation's
                 committed starting point, not a value coalesced away */
              void item.offsetWidth;
              settle(item);
            } else {
              /* Refused: it eases back to where it came from, which is
                 the whole message. */
              settle(item);
            }
          };

          window.addEventListener("pointermove", onMove);
          window.addEventListener("pointerup", onUp);
          window.addEventListener("pointercancel", onUp);
        });

        /* The same move, by keyboard. The items are already focusable
           for the blurb, and a drag only a mouse can perform would put
           the board out of reach entirely. Arrow keys step one cell and
           obey exactly the same rule. */
        /* Any key means the keyboard has taken over, so the focus ring
           is wanted again from here — including the arrow keys that are
           about to move the item. */
        item.addEventListener("keydown", (event) => {
          delete item.dataset.pointerFocus;

          const step = {
            ArrowLeft: [-1, 0],
            ArrowRight: [1, 0],
            ArrowUp: [0, -1],
            ArrowDown: [0, 1],
          }[event.key];
          if (!step) return;

          const pos = placed.get(item);
          if (!pos) return;
          event.preventDefault();

          const col = pos.col + step[0];
          const row = pos.row + step[1];
          if (!fits(col, row, pos.w, pos.h, occupiedCells(item))) return;

          placed.set(item, { col: col, row: row, w: pos.w, h: pos.h });
          applyPosition(item);
        });

        /* leaving the item resets the question — the next focus decides
           for itself whether it deserves a ring */
        item.addEventListener("blur", () => {
          delete item.dataset.pointerFocus;
        });
      });

      syncBoard();
      window.addEventListener("resize", syncBoard);
    }
  }

})();
