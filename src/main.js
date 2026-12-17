import './style.css';

const sections = [...document.querySelectorAll('.chapter')];
const links = [...document.querySelectorAll('.side-nav a')];
const reduced = matchMedia('(prefers-reduced-motion: reduce)');
let active = null;

sections.forEach((section, index) => {
  const video = section.querySelector('video');
  video.src = `${import.meta.env.BASE_URL}m4-film.mp4`;
  video.addEventListener('loadedmetadata', () => {
    const length = video.duration / sections.length;
    video.dataset.start = String(length * index);
    video.dataset.end = String(length * (index + 1));
    video.currentTime = length * index;
    if (section === active && !reduced.matches) video.play().catch(() => {});
  });
  video.addEventListener('timeupdate', () => {
    if (video.currentTime >= Number(video.dataset.end)) video.currentTime = Number(video.dataset.start);
  });
});
const observer = new IntersectionObserver(entries => {
  entries.forEach(entry => {
    const video = entry.target.querySelector('video');
    if (entry.isIntersecting) {
      active = entry.target;
      links.forEach((link, index) => link.classList.toggle('active', sections[index] === active));
      if (!reduced.matches && video.readyState >= 1) video.play().catch(() => {});
    }
  });
}, { threshold: .5 });
sections.forEach(section => observer.observe(section));
addEventListener('scroll', () => {
  const range = document.documentElement.scrollHeight - innerHeight;
  document.querySelector('.progress i').style.transform = `scaleX(${range ? scrollY / range : 0})`;
}, { passive: true });

// Start each film before it reaches the viewport so the dissolve is already moving.
const playbackObserver = new IntersectionObserver(entries => {
  entries.forEach(({ target, isIntersecting }) => {
    const video = target.querySelector('video');
    if (isIntersecting && !reduced.matches && video.readyState >= 1) video.play().catch(() => {});
    else if (!isIntersecting) video.pause();
  });
}, { rootMargin: '20% 0px', threshold: 0 });
sections.forEach(section => playbackObserver.observe(section));

