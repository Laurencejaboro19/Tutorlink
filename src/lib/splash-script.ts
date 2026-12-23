export const SPLASH_KEY = "tl_splash";

/**
 * Runs inline in <head>. The splash is plain HTML and CSS that is already in the page, so it
 * paints with the first frame; this only decides whether to show it (once each time the app or
 * site is opened) and hides it when the page is ready. It never blocks taps, waits at most
 * 2.5 seconds, and the CSS hides it by itself if scripts fail.
 */
export const SPLASH_BOOT_SCRIPT = `(function(){var r=document.documentElement;try{if(sessionStorage.getItem('${SPLASH_KEY}')){r.classList.add('tl-splash-off');return}sessionStorage.setItem('${SPLASH_KEY}','1')}catch(e){r.classList.add('tl-splash-off');return}var t=Date.now(),done=false;function out(){if(done)return;done=true;setTimeout(function(){r.classList.add('tl-splash-out');setTimeout(function(){r.classList.add('tl-splash-off')},320)},Math.max(0,750-(Date.now()-t)))}if(document.readyState!=='loading')out();else document.addEventListener('DOMContentLoaded',out);setTimeout(out,2500)})();`;
