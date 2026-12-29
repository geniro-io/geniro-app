import { FRAME_SOURCE } from '../use-frame-links';

export const ANNOUNCING_PAGE_URL = `data:text/html,<script>parent.postMessage({source:'${FRAME_SOURCE}',type:'ready'},'*')</script>`;
