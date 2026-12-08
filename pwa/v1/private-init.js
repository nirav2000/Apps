// Shared install-only bootstrap for private apps. No UI or auth changes.
import {initPWA} from './index.js';
const scope=new URL('./',document.baseURI).pathname;
initPWA({serviceWorkerUrl:scope+'sw.js',scope}).catch(error=>console.warn('[Apps PWA]',error));
