import { FRAME_SOURCE } from '../use-frame-links';

/** A blank page that announces itself as a published page does, so its frame reads as loaded. */
export const ANNOUNCING_PAGE_URL = `data:text/html,<script>parent.postMessage({source:'${FRAME_SOURCE}',type:'ready'},'*')</script>`;
