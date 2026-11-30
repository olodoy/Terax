(() => {
  const header = document.querySelector(".site-header");
  const menuBtn = document.getElementById("menu-btn");
  const mobileNav = document.getElementById("mobile-nav");
  const story = document.getElementById("story");
  const storyBar = document.getElementById("story-bar");
  const year = document.getElementById("year");
  const scenes = [...document.querySelectorAll(".scene")];

  if (year) year.textContent = String(new Date().getFullYear());

  menuBtn?.addEventListener("click", () => {
    const open = menuBtn.getAttribute("aria-expanded") === "true";
    menuBtn.setAttribute("aria-expanded", String(!open));
    mobileNav.hidden = open;
  });

  mobileNav?.querySelectorAll("a").forEach((link) => {
    link.addEventListener("click", () => {
      menuBtn.setAttribute("aria-expanded", "false");
      mobileNav.hidden = true;
    });
  });

  const animateCount = (el) => {
    if (el.dataset.done) return;
    el.dataset.done = "1";
    const target = Number(el.dataset.count || 0);
    const suffix = el.dataset.suffix || "";
    const duration = 1200;
    const start = performance.now();
    const tick = (now) => {
      const t = Math.min(1, (now - start) / duration);
      const eased = 1 - Math.pow(1 - t, 3);
      const value = target * eased;
      el.textContent = `${value.toFixed(target % 1 ? 2 : 0).replace(".", ",")}${suffix}`;
      if (t < 1) requestAnimationFrame(tick);
    };
    requestAnimationFrame(tick);
  };

  const clamp = (n, min, max) => Math.min(max, Math.max(min, n));

  const update = () => {
    const y = window.scrollY;
    header?.classList.toggle("is-scrolled", y > 20);

    if (story && storyBar) {
      const start = story.offsetTop;
      const end = story.offsetTop + story.offsetHeight - window.innerHeight;
      const p = end > start ? clamp((y - start) / (end - start), 0, 1) : 0;
      storyBar.style.width = `${p * 100}%`;
    }

    const center = window.innerHeight * 0.48;
    let best = null;
    let bestDist = Infinity;

    scenes.forEach((scene) => {
      const rect = scene.getBoundingClientRect();
      const mid = rect.top + rect.height * 0.38;
      const dist = Math.abs(mid - center);
      const visible = rect.bottom > 120 && rect.top < window.innerHeight - 60;
      if (visible && dist < bestDist) {
        bestDist = dist;
        best = scene;
      }
    });

    scenes.forEach((scene) => {
      const active = scene === best;
      scene.classList.toggle("is-active", active);
      if (active) scene.querySelectorAll("[data-count]").forEach(animateCount);
    });
  };

  let ticking = false;
  const onScroll = () => {
    if (ticking) return;
    ticking = true;
    requestAnimationFrame(() => {
      update();
      ticking = false;
    });
  };

  window.addEventListener("scroll", onScroll, { passive: true });
  window.addEventListener("resize", onScroll);
  update();
})();
