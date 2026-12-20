export const THEME_STORAGE_KEY = "tl-theme";

/**
 * Runs inline in <head> before first paint, so the page never flashes the wrong theme.
 * Kept as a string (not a module) because it must execute before React hydrates.
 */
export const THEME_BOOT_SCRIPT = `(function(){try{var p=localStorage.getItem('${THEME_STORAGE_KEY}');if(p!=='light'&&p!=='dark')p='system';var d=p==='dark'||(p==='system'&&window.matchMedia('(prefers-color-scheme: dark)').matches);var r=document.documentElement;if(d)r.classList.add('dark');else r.classList.remove('dark');r.setAttribute('data-theme-pref',p);}catch(e){}})();`;

