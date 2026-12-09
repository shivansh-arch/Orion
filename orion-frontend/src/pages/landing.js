import { navigate } from '../router.js';
import { themeToggleHtml } from '../theme/theme.js';
import { startConstellation } from '../utils/constellation.js';
import { attachDepth } from '../utils/depth.js';
import { attachReveal } from '../utils/reveal.js';
import { attachTilt } from '../utils/tilt.js';
import { startStarfield } from '../utils/starfield.js';
import { spaceBackdropHtml } from '../components/shell.js';

const REPO_URL = 'https://github.com/shivansh-arch/Orion';

// Section links scroll within the page: the app uses #/... for its own routes.
const NAV_LINK = 'text-on-surface-variant hover:text-primary transition-colors font-medium';
const ICON_BOX = 'tilt-pop w-12 h-12 rounded-xl flex items-center justify-center mb-6';
// Written out in full: Tailwind only generates classes it can find in the source.
const TONES = {
  primary: 'bg-primary/10 text-primary',
  secondary: 'bg-secondary/10 text-secondary',
  tertiary: 'bg-tertiary/10 text-tertiary',
};

function feature({ icon, tone, title, text, span, extra = '' }) {
  return `
      <article data-reveal class="tilt-card ${span} glass-card rounded-[2rem] p-8 md:p-10 flex flex-col">
        <div class="${ICON_BOX} ${TONES[tone]}">
          <span class="material-symbols-outlined text-[28px]">${icon}</span>
        </div>
        <h3 class="font-headline-md text-headline-md mb-3">${title}</h3>
        <p class="text-on-surface-variant">${text}</p>
        ${extra}
      </article>`;
}

function step(number, title, text) {
  return `
          <li data-reveal class="flex gap-6">
            <span class="flex-shrink-0 w-12 h-12 rounded-full border border-primary/40 flex items-center justify-center text-primary font-code">${number}</span>
            <div>
              <h3 class="font-bold text-lg mb-1">${title}</h3>
              <p class="text-on-surface-variant">${text}</p>
            </div>
          </li>`;
}

function check(text) {
  return `<li class="flex gap-3"><span class="material-symbols-outlined text-secondary text-[20px]">verified_user</span><span>${text}</span></li>`;
}

export function render() {
  return `
${spaceBackdropHtml()}
<header class="fixed top-0 w-full z-50 bg-surface/70 backdrop-blur-md border-b border-outline-variant/10">
  <nav class="flex justify-between items-center h-16 px-margin-mobile md:px-margin-desktop max-w-container-max mx-auto">
    <div class="flex items-center gap-8">
      <span class="flex items-center gap-2 font-display-lg text-headline-md font-bold text-on-surface">
        <span class="material-symbols-outlined text-primary" style="font-variation-settings: 'FILL' 1;">auto_awesome</span>Orion
      </span>
      <div class="hidden md:flex items-center gap-6">
        <button type="button" data-scroll="features" class="${NAV_LINK}">Features</button>
        <button type="button" data-scroll="how-it-works" class="${NAV_LINK}">How it works</button>
        <button type="button" data-scroll="security" class="${NAV_LINK}">Security</button>
        <a href="${REPO_URL}" target="_blank" rel="noopener noreferrer" class="${NAV_LINK}">GitHub</a>
      </div>
    </div>
    <div class="flex items-center gap-1 sm:gap-4">
      ${themeToggleHtml()}
      <button id="nav-login" class="text-on-surface-variant font-medium hover:text-primary transition-colors px-2">Log in</button>
      <button id="nav-get-started" class="bg-primary text-on-primary px-4 sm:px-6 py-2 rounded-full text-sm sm:text-base font-semibold active:opacity-80 transition-all">Get started</button>
    </div>
  </nav>
</header>

<main class="relative overflow-hidden">
  <!-- Hero: the 3D Orion constellation (src/utils/constellation.js) draws behind the text.
       The text sits in depth layers that part with the pointer and tip back as you scroll (src/utils/depth.js). -->
  <section id="hero" class="hero-depth relative isolate min-h-[92vh] flex items-center pt-28 pb-20">
    <canvas id="hero-constellation" class="hero-canvas absolute inset-0 w-full h-full -z-10 pointer-events-none" aria-hidden="true"></canvas>
    <div class="ethereal-glow absolute top-[-10%] left-[-10%] w-[600px] h-[600px] -z-20 pointer-events-none"></div>
    <div class="hero-content relative w-full px-margin-mobile md:px-margin-desktop max-w-container-max mx-auto text-center lg:text-left">
      <div class="lg:max-w-[52%]">
      <div data-depth="1" class="inline-flex items-center gap-2 px-4 py-1 rounded-full bg-primary/10 border border-primary/20 text-primary mb-8">
        <span class="material-symbols-outlined text-[18px]">key</span>
        <span class="font-label-sm text-label-sm uppercase tracking-widest">Open source · Bring your own AI key</span>
      </div>
      <h1 data-depth="3" class="font-display-lg text-[40px] md:text-[60px] leading-[1.05] tracking-tight mb-8 max-w-4xl mx-auto lg:mx-0">
        An AI research partner<br /><span class="text-primary">that runs on your own key.</span>
      </h1>
      <p data-depth="2" class="text-on-surface-variant font-body-lg text-body-lg max-w-2xl mx-auto lg:mx-0 mb-12">
        Orion sends each question to the right agent, searches the web and Wikipedia, and remembers your conversation.
        Connect GitHub and its mentor reads your real repos to suggest what to build next.
      </p>
      <div data-depth="4" class="flex flex-col sm:flex-row items-center justify-center lg:justify-start gap-4 sm:gap-6">
        <button id="hero-get-started" class="shimmer-btn bg-primary text-on-primary font-bold px-10 py-4 rounded-xl text-lg flex items-center gap-3 transition-transform hover:scale-[1.02] active:scale-95">
          Get started free <span class="material-symbols-outlined">arrow_forward</span>
        </button>
        <a href="${REPO_URL}" target="_blank" rel="noopener noreferrer" class="glass-card text-on-surface font-medium px-10 py-4 rounded-xl text-lg flex items-center gap-3">
          <span class="material-symbols-outlined">code</span> View the source
        </a>
      </div>
      </div>
      <p class="hidden lg:block absolute right-margin-desktop bottom-0 translate-y-16 font-label-sm text-label-sm uppercase tracking-widest text-on-surface-variant/70">Orion · real star positions and distances</p>
    </div>
  </section>

  <!-- Features: what Orion really does -->
  <section id="features" class="scroll-mt-20 py-24 px-margin-mobile md:px-margin-desktop max-w-container-max mx-auto">
    <h2 data-reveal class="font-display-lg text-[32px] md:text-[40px] mb-12 text-center">What Orion does</h2>
    <div class="tilt-grid grid grid-cols-1 md:grid-cols-12 gap-6">
      ${feature({ span: 'md:col-span-7', icon: 'hub', tone: 'primary', title: 'Agents that route your question',
    text: 'An orchestrator reads each message and hands it to the right specialist: a researcher that searches the web, Wikipedia and pages you link, or a coder for programming questions.' })}
      ${feature({ span: 'md:col-span-5', icon: 'key', tone: 'secondary', title: 'Your own AI key',
    text: 'Pick Groq, OpenAI or OpenRouter and any model. Orion tests the key before saving it, stores it encrypted, and never shows it again.' })}
      ${feature({ span: 'md:col-span-5', icon: 'forum', tone: 'tertiary', title: 'Conversation memory',
    text: 'Every chat is saved, and the last 20 messages travel with each question, so follow-ups just work.' })}
      ${feature({ span: 'md:col-span-7', icon: 'school', tone: 'primary', title: 'GitHub developer mentor',
    text: 'Connect GitHub and Orion reads your public repos and commits, writes a developer profile, and suggests three next projects, each tied to work you have already done.' })}
    </div>
  </section>

  <!-- How it works -->
  <section id="how-it-works" class="scroll-mt-20 py-24 relative">
    <div class="max-w-container-max mx-auto px-margin-mobile md:px-margin-desktop grid md:grid-cols-2 gap-16 items-center">
      <div>
        <h2 data-reveal class="font-display-lg text-[32px] md:text-[40px] mb-8 leading-tight">Up and running in three steps</h2>
        <ol class="space-y-8">
          ${step('01', 'Create an account', 'With your email, or one click with Google.')}
          ${step('02', 'Add your AI key', 'In Settings → AI model. Groq has a free tier, so you can start at no cost.')}
          ${step('03', 'Ask, or connect GitHub', 'Chat with the agents, or sync your GitHub for a profile and project ideas.')}
        </ol>
      </div>
      <div data-reveal class="tilt-card glass-card rounded-[2rem] p-8 font-code text-sm space-y-3" aria-hidden="true">
        <p class="text-on-surface-variant">you › what changed in Python 3.13?</p>
        <p class="text-secondary">orchestrator › routing to the researcher</p>
        <p class="text-secondary">researcher › searching the web and Wikipedia…</p>
        <p class="text-on-surface">orion › Python 3.13 adds a new interactive shell, an experimental free-threaded build…</p>
      </div>
    </div>
  </section>

  <!-- Security -->
  <section id="security" class="scroll-mt-20 py-24 px-margin-mobile md:px-margin-desktop max-w-container-max mx-auto grid md:grid-cols-2 gap-12 items-center">
    <div data-reveal>
      <h2 class="font-display-lg text-[32px] md:text-[40px] mb-6 leading-tight">Built with security first</h2>
      <p class="text-on-surface-variant mb-6">Orion is a portfolio project, built and reviewed problem by problem with the fixes written up.</p>
      <a href="/privacy.html" class="text-primary underline">Read the privacy notice</a>
    </div>
    <ul data-reveal class="tilt-card glass-card rounded-[2rem] p-8 space-y-4 text-on-surface">
      ${check('AI keys encrypted at rest (AES-256-GCM), never sent back to the browser')}
      ${check('Sessions in httpOnly cookies, revoked on log-out everywhere')}
      ${check('Strict Content Security Policy: no inline or third-party scripts')}
      ${check('Web fetching blocked from private and internal addresses')}
      ${check('Rate limits on sign-in, chat and key checks')}
    </ul>
  </section>

  <!-- Call to action -->
  <section class="py-24 px-margin-mobile md:px-margin-desktop">
    <div data-reveal class="max-w-4xl mx-auto glass-card rounded-[2rem] p-10 md:p-16 text-center relative overflow-hidden">
      <div class="ethereal-glow absolute inset-0 -z-10 pointer-events-none"></div>
      <h2 class="font-display-lg text-[32px] md:text-[48px] mb-6">Ready to try it?</h2>
      <p class="text-on-surface-variant mb-10 max-w-xl mx-auto">Free to use with your own AI key. No card, no trial.</p>
      <div class="flex flex-col sm:flex-row justify-center gap-4">
        <button id="cta-create-account" class="bg-on-surface text-background font-bold px-12 py-4 rounded-xl hover:opacity-90 transition-opacity">Create an account</button>
        <a href="${REPO_URL}" target="_blank" rel="noopener noreferrer" class="border border-outline-variant/40 px-12 py-4 rounded-xl hover:bg-tint/5 transition-colors">View on GitHub</a>
      </div>
    </div>
  </section>
</main>

<footer class="border-t border-outline-variant/10 py-10 px-margin-mobile md:px-margin-desktop">
  <div class="max-w-container-max mx-auto flex flex-col md:flex-row justify-between items-center gap-4 text-on-surface-variant font-label-sm text-label-sm">
    <span>© <span id="footer-year"></span> Orion · open-source portfolio project</span>
    <div class="flex items-center gap-6 uppercase tracking-wider">
      <a href="/privacy.html" class="hover:text-primary transition-colors">Privacy</a>
      <a href="${REPO_URL}" target="_blank" rel="noopener noreferrer" class="hover:text-primary transition-colors">GitHub</a>
    </div>
  </div>
</footer>
  `;
}

export function init() {
  document.getElementById('nav-login')?.addEventListener('click', () => navigate('#/login'));
  document.getElementById('nav-get-started')?.addEventListener('click', () => navigate('#/signup'));
  document.getElementById('hero-get-started')?.addEventListener('click', () => navigate('#/signup'));
  document.getElementById('cta-create-account')?.addEventListener('click', () => navigate('#/signup'));
  document.getElementById('footer-year').textContent = String(new Date().getFullYear());

  const smooth = !window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  for (const button of document.querySelectorAll('[data-scroll]')) {
    button.addEventListener('click', () => {
      document.getElementById(button.dataset.scroll)?.scrollIntoView({ behavior: smooth ? 'smooth' : 'auto' });
    });
  }

  const stopStars = startConstellation(document.getElementById('hero-constellation'));
  const stopSpace = startStarfield(document.getElementById('app-space'));
  const stopTilt = attachTilt(document.querySelector('main'));
  const stopReveal = attachReveal(document.querySelector('main'));
  const stopDepth = attachDepth(document.getElementById('hero'));
  // The router calls this when you leave the homepage.
  return () => {
    stopStars();
    stopSpace();
    stopTilt();
    stopReveal();
    stopDepth();
  };
}
