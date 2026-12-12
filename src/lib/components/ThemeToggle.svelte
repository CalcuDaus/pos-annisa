<script lang="ts">
  import { theme } from "$lib/stores/theme.svelte";
</script>

<button
  type="button"
  class="neumorphic-toggle"
  class:is-dark={theme.current === "dark"}
  class:is-light={theme.current === "light"}
  onclick={() => theme.toggle()}
  title={theme.current === "dark" ? "Ganti ke Mode Terang" : "Ganti ke Mode Gelap"}
  aria-label="Toggle Mode Terang / Gelap"
>
  <!-- Dark Mode Text (Left Side) -->
  <div class="toggle-text text-dark" class:active={theme.current === "dark"}>
    <span class="text-line">DARK</span>
    <span class="text-line">MODE</span>
  </div>

  <!-- Light Mode Text (Right Side) -->
  <div class="toggle-text text-light" class:active={theme.current === "light"}>
    <span class="text-line">LIGHT</span>
    <span class="text-line">MODE</span>
  </div>

  <!-- Neumorphic Sliding Thumb -->
  <div class="toggle-thumb">
    {#if theme.current === "dark"}
      <svg class="thumb-icon" width="22" height="22" viewBox="0 0 24 24" fill="none">
        <!-- Crescent Moon -->
        <path
          d="M13.5 3.5 C10.2 4.2 7.5 7.2 7.5 11 C7.5 15.4 11 19 15.5 19 C17.3 19 19 18.3 20.3 17.2 C15 17 11.2 12.8 12 7.5 C12.3 6.1 12.8 4.7 13.5 3.5 Z"
          fill="none"
          stroke="currentColor"
          stroke-width="2.2"
          stroke-linejoin="round"
          stroke-linecap="round"
        />
        <!-- 4-point Star 1 (Top Right) -->
        <path
          d="M 18 3 C 18 4.4 19 5.4 20.5 5.4 C 19 5.4 18 6.4 18 7.8 C 18 6.4 17 5.4 15.5 5.4 C 17 5.4 18 4.4 18 3 Z"
          fill="currentColor"
        />
        <!-- 4-point Star 2 (Lower Right) -->
        <path
          d="M 18.8 9.5 C 18.8 10.4 19.4 11.1 20.4 11.1 C 19.4 11.1 18.8 11.8 18.8 12.7 C 18.8 11.8 18.2 11.1 17.2 11.1 C 18.2 11.1 18.8 10.4 18.8 9.5 Z"
          fill="currentColor"
        />
      </svg>
    {:else}
      <svg class="thumb-icon" width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.3" stroke-linecap="round">
        <!-- Sun Hollow Core -->
        <circle cx="12" cy="12" r="4.6" />
        <!-- 8 Radiating Sun Rays -->
        <line x1="12" y1="2" x2="12" y2="4.5" />
        <line x1="12" y1="19.5" x2="12" y2="22" />
        <line x1="2" y1="12" x2="4.5" y2="12" />
        <line x1="19.5" y1="12" x2="22" y2="12" />
        <line x1="4.93" y1="4.93" x2="6.7" y2="6.7" />
        <line x1="17.3" y1="17.3" x2="19.07" y2="19.07" />
        <line x1="4.93" y1="19.07" x2="6.7" y2="17.3" />
        <line x1="17.3" y1="6.7" x2="19.07" y2="4.93" />
      </svg>
    {/if}
  </div>
</button>

<style>
  .neumorphic-toggle {
    position: relative;
    width: 124px;
    height: 48px;
    border-radius: 9999px;
    border: none;
    outline: none;
    cursor: pointer;
    user-select: none;
    display: inline-flex;
    align-items: center;
    box-sizing: border-box;
    padding: 0;
    transition: background-color 0.35s ease, box-shadow 0.35s ease;
    flex-shrink: 0;
  }

  .neumorphic-toggle:focus-visible {
    box-shadow: 0 0 0 3px var(--primary-glow);
  }

  /* --- LIGHT MODE TRACK (Warm Ceramic & Terracotta Inset) --- */
  .neumorphic-toggle.is-light {
    background: #eae2d9;
    box-shadow: 
      inset 3px 3px 6px rgba(161, 70, 70, 0.16),
      inset -3px -3px 6px rgba(255, 255, 255, 0.95),
      0 1px 2px rgba(0, 0, 0, 0.04);
  }

  /* --- DARK MODE TRACK (Warm Obsidian & Amber Inset) --- */
  .neumorphic-toggle.is-dark {
    background: #191313;
    box-shadow: 
      inset 4px 4px 8px rgba(0, 0, 0, 0.85),
      inset -2px -2px 5px rgba(255, 255, 255, 0.04),
      0 1px 2px rgba(0, 0, 0, 0.25);
  }

  /* --- NEUMORPHIC THUMB --- */
  .toggle-thumb {
    position: absolute;
    top: 5px;
    left: 5px;
    width: 38px;
    height: 38px;
    border-radius: 50%;
    display: flex;
    align-items: center;
    justify-content: center;
    transition: transform 0.35s cubic-bezier(0.34, 1.25, 0.64, 1), background-color 0.3s ease, box-shadow 0.35s ease, color 0.3s ease;
    z-index: 2;
  }

  /* Light Mode Thumb styling */
  .neumorphic-toggle.is-light .toggle-thumb {
    transform: translateX(0);
    background: #ffffff;
    color: #da6556;
    box-shadow: 
      2px 4px 8px rgba(161, 70, 70, 0.18),
      -2px -2px 6px rgba(255, 255, 255, 0.95),
      inset 1px 1px 2px rgba(255, 255, 255, 0.8);
  }

  /* Dark Mode Thumb styling */
  .neumorphic-toggle.is-dark .toggle-thumb {
    transform: translateX(76px);
    background: #2a2020;
    color: #fdb773;
    box-shadow: 
      3px 4px 9px rgba(0, 0, 0, 0.65),
      -2px -2px 5px rgba(255, 255, 255, 0.06),
      inset 1px 1px 2px rgba(255, 255, 255, 0.08);
  }

  /* Active Press Feel */
  .neumorphic-toggle:active .toggle-thumb {
    width: 40px;
  }

  .thumb-icon {
    display: block;
    transition: transform 0.35s ease;
  }

  .neumorphic-toggle:hover .thumb-icon {
    transform: scale(1.1) rotate(8deg);
  }

  /* --- LABELS --- */
  .toggle-text {
    position: absolute;
    display: flex;
    flex-direction: column;
    align-items: center;
    justify-content: center;
    font-family: var(--font-sans);
    font-weight: 800;
    font-size: 9.5px;
    line-height: 1.15;
    letter-spacing: 0.08em;
    pointer-events: none;
    transition: opacity 0.25s ease, transform 0.25s ease;
    opacity: 0;
  }

  .text-line {
    display: block;
  }

  /* Dark text on the left */
  .text-dark {
    left: 17px;
    color: #7a635f;
    transform: scale(0.9);
  }

  .text-dark.active {
    opacity: 1;
    transform: scale(1);
  }

  /* Light text on the right */
  .text-light {
    right: 17px;
    color: #8c736e;
    transform: scale(0.9);
  }

  .text-light.active {
    opacity: 1;
    transform: scale(1);
  }

  /* Compact circular icon button on tablets & mobile (prevents Navbar crowding/overlap) */
  @media (max-width: 960px), (max-height: 520px) {
    .neumorphic-toggle {
      width: 36px;
      height: 36px;
      border-radius: 10px;
      justify-content: center;
      background: var(--bg-surface) !important;
      border: 1px solid var(--border-subtle);
      box-shadow: var(--shadow-raised) !important;
    }

    .toggle-text {
      display: none;
    }

    .toggle-thumb {
      position: static;
      width: 28px;
      height: 28px;
      transform: none !important;
      background: transparent !important;
      box-shadow: none !important;
    }

    .neumorphic-toggle:active .toggle-thumb {
      width: 28px;
    }

    .thumb-icon {
      width: 18px;
      height: 18px;
    }
  }
</style>
