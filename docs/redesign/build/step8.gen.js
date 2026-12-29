M.cssBase =
  "\n.mk{--sans:'Inter',ui-sans-serif,system-ui,-apple-system,sans-serif;--mono:'JetBrains Mono',ui-monospace,SFMono-Regular,Menlo,monospace;--serif:'Newsreader','Iowan Old Style',Georgia,serif;\n  font-family:var(--font);font-size:13px;line-height:1.45;color:var(--tx);text-align:left;-webkit-font-smoothing:antialiased;letter-spacing:0;font-weight:400;cursor:default;user-select:none}\n.mk *{box-sizing:border-box;margin:0;padding:0}\n.mk b{font-weight:600}\n.mk .ic{width:16px;height:16px;stroke-width:1.75;flex:none;display:block}\n.mk .ic.s{width:14px;height:14px}.mk .ic.xs{width:12px;height:12px}.mk .ic.l{width:20px;height:20px}\n.mk .av{width:20px;height:20px;border-radius:50%;display:inline-grid;place-items:center;font:600 10px/1 var(--sans);color:#1b1a18;flex:none}\n.mk .av.m{background:#b9a0da}.mk .av.k{background:#88aede}.mk .av.t{background:#93c89b}.mk .av.u{background:#b3ada2}\n.mk .av.lg{width:28px;height:28px;font-size:12px}\n.mk .avs{display:flex}.mk .avs .av{box-shadow:0 0 0 2px var(--avs-ring,var(--bg2))}.mk .avs .av+.av{margin-left:-6px}\n.mk .spin{width:12px;height:12px;border-radius:50%;border:1.5px solid var(--ac);border-right-color:transparent;animation:mk-spin 1s linear infinite;flex:none;display:block}\n@keyframes mk-spin{to{transform:rotate(360deg)}}\n.mk .shim{background:linear-gradient(90deg,var(--tx2) 0%,var(--tx) 45%,var(--tx2) 90%);background-size:200% 100%;-webkit-background-clip:text;background-clip:text;color:transparent;animation:mk-shim 2.4s linear infinite}\n@keyframes mk-shim{from{background-position:200% 0}to{background-position:0 0}}\n@media (prefers-reduced-motion:reduce){.mk .spin,.mk .shim{animation:none}.mk .shim{color:var(--tx2);background:none}}\n.mk .row{display:flex;align-items:center;gap:8px;min-width:0}\n.mk .tr{overflow:hidden;text-overflow:ellipsis;white-space:nowrap;min-width:0}\n.mk .grow{flex:1;min-width:0}\n.mk .num{font-variant-numeric:tabular-nums}\n.mk .nw{white-space:nowrap}\n.mk .ok{color:var(--ok)}.mk .bad{color:var(--bad)}.mk .acc{color:var(--ac)}.mk .mu{color:var(--tx2)}.mk .fa{color:var(--tx3)}\n.mk .kbd{font:500 10.5px/16px var(--mono);color:var(--tx3);border:1px solid var(--line);border-radius:4px;padding:0 4px;white-space:nowrap}\n.mk .lights{display:flex;gap:8px;flex:none}.mk .lights i{width:12px;height:12px;border-radius:50%;display:block}\n.mk .lights i:nth-child(1){background:#ff5f57}.mk .lights i:nth-child(2){background:#febc2e}.mk .lights i:nth-child(3){background:#28c840}\n.mk .ring{width:14px;height:14px;border-radius:50%;background:conic-gradient(var(--ac) calc(var(--p)*1%),var(--bg4) 0);-webkit-mask:radial-gradient(circle,transparent 4px,#000 4.5px);mask:radial-gradient(circle,transparent 4px,#000 4.5px);flex:none;display:block}\n.mk .udot{width:7px;height:7px;border-radius:50%;background:var(--ac);display:block}\n.mk.desk{width:1280px;height:800px;background:var(--bg0);border-radius:12px;overflow:hidden;position:relative;display:flex;flex-direction:column}\n.mk.phone{width:390px;height:844px;background:var(--bg2);border-radius:44px;overflow:hidden;position:relative;display:flex;flex-direction:column}\n.mk .sb{height:50px;flex:none;display:flex;align-items:flex-end;justify-content:space-between;padding:0 30px 8px;font:600 15px/1 var(--sans);color:var(--tx)}\n.mk .sb .row{gap:5px}\n.mk .home{height:26px;flex:none;display:grid;place-items:center}.mk .home i{width:134px;height:5px;border-radius:3px;background:var(--tx);opacity:.85;display:block}\n";
M.cssA =
  '\n.mk[data-dir=a]{--font:var(--sans)}\n.mk[data-dir=a][data-th=dark]{--bg0:#111110;--bg1:#171615;--bg2:#1c1b19;--bg3:#252321;--bg4:#2d2b28;--line:rgba(255,255,255,.075);--tx:#eceae4;--tx2:#a39f96;--tx3:#757169;--ac:#dda765;--ac-ink:#201c17;--ac-soft:rgba(221,167,101,.14);--ok:#a5bc80;--bad:#e08a70;--bad-soft:rgba(224,138,112,.14)}\n.mk[data-dir=a][data-th=light]{--bg0:#e8e6de;--bg1:#f1efe8;--bg2:#fbfaf6;--bg3:#ffffff;--bg4:#eae7de;--line:rgba(40,32,18,.1);--tx:#1f1e1a;--tx2:#67635a;--tx3:#958f84;--ac:#a2671f;--ac-ink:#fff;--ac-soft:rgba(162,103,31,.11);--ok:#55752c;--bad:#b4533a;--bad-soft:rgba(180,83,58,.1)}\n.a-tb{height:38px;display:flex;align-items:center;padding:0 14px;flex:none;position:relative}\n.a-cmd{position:absolute;left:50%;transform:translateX(-50%);display:flex;align-items:center;gap:8px;height:24px;width:360px;padding:0 6px 0 9px;border-radius:6px;background:var(--bg3);color:var(--tx3);font-size:12px}\n.a-tbr{margin-left:auto;display:flex;align-items:center;gap:14px;color:var(--tx2)}\n.a-need{display:flex;align-items:center;gap:6px;color:var(--ac);font-size:12px;font-weight:500;white-space:nowrap}\n.a-body{flex:1;display:flex;min-height:0}\n.a-rail{width:64px;display:flex;flex-direction:column;align-items:center;gap:2px;padding:2px 0 10px;flex:none}\n.a-ni{width:54px;height:46px;border-radius:8px;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:3px;color:var(--tx2);font-size:10px;font-weight:500;position:relative;flex:none}\n.a-ni .ic{width:18px;height:18px}\n.a-ni.on{background:var(--bg4);color:var(--tx)}.a-ni.on .ic{color:var(--ac)}\n.a-badge{position:absolute;top:3px;right:9px;min-width:15px;height:15px;border-radius:8px;background:var(--ac);color:var(--ac-ink);font:700 9.5px/15px var(--sans);text-align:center;padding:0 4px}\n.a-list{width:280px;background:var(--bg1);border-radius:10px 0 0 0;display:flex;flex-direction:column;border-right:1px solid var(--line);flex:none;overflow:hidden}\n.a-lh{height:46px;display:flex;align-items:center;gap:2px;padding:0 8px 0 16px;flex:none}\n.a-lh b{font-size:14px}\n.a-ib{width:28px;height:28px;border-radius:6px;display:grid;place-items:center;color:var(--tx2);flex:none}\n.a-sec{display:flex;align-items:center;gap:6px;padding:12px 16px 5px;font-size:11.5px;font-weight:500;color:var(--tx3)}\n.a-sec.need{color:var(--ac)}\n.a-row{margin:0 6px;padding:7px 10px;border-radius:8px;display:flex;flex-direction:column;gap:2px}\n.a-row.on{background:var(--bg4)}\n.a-st{width:14px;display:grid;place-items:center;flex:none}\n.a-rt{font-size:13px;font-weight:500}.a-rt.rd{font-weight:400;color:var(--tx2)}\n.a-time{font-size:11.5px;color:var(--tx3);white-space:nowrap}\n.a-sub{font-size:12px;color:var(--tx2);padding-left:22px}\n.a-pr{display:inline-flex;align-items:center;gap:3px;font-size:11.5px;color:var(--tx2);white-space:nowrap}\n.a-main{flex:1;min-width:0;background:var(--bg2);display:flex;flex-direction:column}\n.a-mh{height:46px;display:flex;align-items:center;gap:10px;padding:0 12px 0 20px;border-bottom:1px solid var(--line);flex:none}\n.a-mh .t{font-size:14px;font-weight:600}\n.a-pillst{display:inline-flex;align-items:center;gap:6px;height:22px;padding:0 8px;border-radius:11px;background:var(--ac-soft);color:var(--ac);font-size:12px;font-weight:500;white-space:nowrap}\n.a-scroll{flex:1;min-height:0;overflow:hidden;display:flex;justify-content:center;padding:18px 20px 0}\n.a-col{width:720px;display:flex;flex-direction:column;gap:12px}\n.a-user{align-self:flex-end;max-width:520px;display:flex;flex-direction:column;align-items:flex-end;gap:3px}\n.a-bub{background:var(--bg4);border-radius:12px 12px 4px 12px;padding:9px 13px;font-size:14px;line-height:1.5}\n.a-meta{font-size:11px;color:var(--tx3)}\n.a-line{display:flex;align-items:center;gap:7px;color:var(--tx2);font-size:12.5px;min-width:0}\n.a-line .ic{color:var(--tx3)}\n.a-prose{font-size:14px;line-height:1.6}\n.a-who{display:flex;align-items:center;gap:7px;font-size:12.5px;margin-bottom:4px}.a-who span{color:var(--tx3)}\n.a-team{background:var(--bg3);border-radius:10px;overflow:hidden}\n.a-team-h{display:flex;align-items:center;gap:8px;height:34px;padding:0 12px;font-size:12px;font-weight:500;color:var(--tx2);border-bottom:1px solid var(--line)}\n.a-call{display:flex;align-items:center;gap:12px;padding:9px 12px}\n.a-call+.a-call{border-top:1px solid var(--line)}\n.a-call-av{display:flex;align-items:center;gap:4px;color:var(--tx3);flex:none}\n.a-ct{font-size:13px;font-weight:500}\n.a-cs{font-size:12px;color:var(--tx2);margin-top:1px}\n.a-chip{display:inline-flex;align-items:center;gap:5px;height:20px;padding:0 7px;border-radius:5px;background:var(--bg4);font-size:11.5px;color:var(--tx2);white-space:nowrap;flex:none}\n.a-state{display:inline-flex;align-items:center;justify-content:flex-end;gap:5px;font-size:12px;width:52px;flex:none;white-space:nowrap;color:var(--tx2)}\n.a-state.ok{color:var(--ok)}\n.a-live{display:flex;align-items:center;gap:8px;font-size:12.5px}\n.a-dock{flex:none;display:flex;justify-content:center;padding:10px 20px 16px}\n.a-dock>div{width:720px}\n.a-shelf{display:flex;align-items:center;gap:6px;margin-bottom:8px;font-size:12px}\n.a-pill{display:inline-flex;align-items:center;gap:5px;height:24px;padding:0 9px;border-radius:6px;background:var(--bg3);color:var(--tx);white-space:nowrap}\n.a-pill .ic{color:var(--tx2)}\n.a-stat{display:inline-flex;align-items:center;gap:5px;color:var(--tx2);white-space:nowrap;margin-left:8px}\n.a-comp{background:var(--bg3);border-radius:12px;padding:12px 10px 8px 14px;box-shadow:0 0 0 1px var(--line)}\n.a-ph{color:var(--tx3);font-size:14px;height:36px}\n.a-agent{display:inline-flex;align-items:center;gap:6px;height:24px;padding:0 8px 0 3px;border-radius:12px;background:var(--bg4);font-size:12px;white-space:nowrap}\n.a-stop{width:28px;height:28px;border-radius:8px;background:var(--bad-soft);color:var(--bad);display:grid;place-items:center;flex:none}\n.a-stop .ic{fill:currentColor}\n/* A phone */\n.ap-h{height:52px;display:flex;align-items:center;gap:4px;padding:0 10px 0 18px;flex:none}\n.ap-h .ttl{font-size:22px;font-weight:650;letter-spacing:-.01em}\n.ap-ib{width:36px;height:36px;border-radius:18px;display:grid;place-items:center;color:var(--tx);flex:none}\n.ap-need{margin:4px 14px 6px;padding:11px 12px;border-radius:12px;background:var(--ac-soft);display:flex;align-items:center;gap:10px}\n.ap-need .t{font-size:14px;font-weight:600}.ap-need .s{font-size:12.5px;color:var(--tx2)}\n.ap-btn{height:30px;padding:0 13px;border-radius:15px;background:var(--ac);color:var(--ac-ink);font-size:13px;font-weight:600;display:grid;place-items:center;flex:none}\n.ap-sec{padding:14px 20px 4px;font-size:12px;font-weight:500;color:var(--tx3)}\n.ap-row{padding:9px 20px;display:flex;flex-direction:column;gap:2px}\n.ap-row .a-rt{font-size:15px}.ap-row .a-sub{font-size:13px;padding-left:22px}.ap-row .a-time{font-size:12px}\n.ap-tabs{flex:none;display:flex;border-top:1px solid var(--line);background:var(--bg1);padding:6px 6px 0}\n.ap-tab{flex:1;height:48px;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:3px;font-size:10.5px;font-weight:500;color:var(--tx3);position:relative}\n.ap-tab .ic{width:22px;height:22px}\n.ap-tab.on{color:var(--tx)}.ap-tab.on .ic{color:var(--ac)}\n.ap-tab .a-badge{top:2px;right:calc(50% - 20px)}\n.ap-th{height:54px;display:flex;align-items:center;gap:6px;padding:0 14px 0 6px;border-bottom:1px solid var(--line);flex:none}\n.ap-th .t{font-size:15px;font-weight:600}\n.ap-th .s{display:flex;align-items:center;gap:6px;font-size:12px;color:var(--tx2)}\n.ap-body{flex:1;min-height:0;overflow:hidden;padding:14px 16px 0;display:flex;flex-direction:column;gap:12px}\n.ap-body .a-bub{font-size:15px}.ap-body .a-prose{font-size:15px}.ap-body .a-user{max-width:310px}\n.ap-body .a-call{padding:10px 12px;gap:10px;align-items:flex-start}\n.ap-body .a-ct{font-size:14px}.ap-body .a-cs{font-size:12.5px;display:flex;align-items:center;gap:6px;margin-top:3px}\n.ap-shelf{flex:none;display:flex;gap:6px;padding:8px 0 8px 16px;font-size:12.5px;overflow:hidden;-webkit-mask:linear-gradient(90deg,#000 86%,transparent);mask:linear-gradient(90deg,#000 86%,transparent)}\n.ap-shelf .a-pill{height:28px;border-radius:14px;padding:0 11px;flex:none}\n.ap-comp{flex:none;margin:0 12px 6px;background:var(--bg3);border-radius:22px;box-shadow:0 0 0 1px var(--line);display:flex;align-items:center;gap:8px;padding:7px 7px 7px 12px;font-size:15px;color:var(--tx3)}\n.ap-comp .a-stop{width:32px;height:32px;border-radius:16px}\n';
M.ic = (n, c = '') => `<i data-lucide="${n}" class="ic ${c}"></i>`;
M.av = (k, extra = '') =>
  `<span class="av ${k} ${extra}">${{ m: 'M', k: 'K', t: 'T', u: 'S', d: 'D' }[k]}</span>`;
M.cssALayout =
  '\n.mk[data-dir=a]{--font:var(--sans)}\n.a-tb{height:38px;display:flex;align-items:center;padding:0 14px;flex:none;position:relative}\n.a-cmd{position:absolute;left:50%;transform:translateX(-50%);display:flex;align-items:center;gap:8px;height:24px;width:360px;padding:0 6px 0 9px;border-radius:6px;background:var(--bg3);color:var(--tx3);font-size:12px}\n.a-tbr{margin-left:auto;display:flex;align-items:center;gap:14px;color:var(--tx2)}\n.a-need{display:flex;align-items:center;gap:6px;color:var(--ac);font-size:12px;font-weight:500;white-space:nowrap}\n.a-body{flex:1;display:flex;min-height:0}\n.a-rail{width:64px;display:flex;flex-direction:column;align-items:center;gap:2px;padding:2px 0 10px;flex:none}\n.a-ni{width:54px;height:46px;border-radius:8px;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:3px;color:var(--tx2);font-size:10px;font-weight:500;position:relative;flex:none}\n.a-ni .ic{width:18px;height:18px}\n.a-ni.on{background:var(--bg4);color:var(--tx)}.a-ni.on .ic{color:var(--ac)}\n.a-badge{position:absolute;top:3px;right:9px;min-width:15px;height:15px;border-radius:8px;background:var(--ac);color:var(--ac-ink);font:700 9.5px/15px var(--sans);text-align:center;padding:0 4px}\n.a-list{width:280px;background:var(--bg1);border-radius:10px 0 0 0;display:flex;flex-direction:column;border-right:1px solid var(--line);flex:none;overflow:hidden}\n.a-lh{height:46px;display:flex;align-items:center;gap:2px;padding:0 8px 0 16px;flex:none}\n.a-lh b{font-size:14px}\n.a-ib{width:28px;height:28px;border-radius:6px;display:grid;place-items:center;color:var(--tx2);flex:none}\n.a-sec{display:flex;align-items:center;gap:6px;padding:12px 16px 5px;font-size:11.5px;font-weight:500;color:var(--tx3)}\n.a-sec.need{color:var(--ac)}\n.a-row{margin:0 6px;padding:7px 10px;border-radius:8px;display:flex;flex-direction:column;gap:2px}\n.a-row.on{background:var(--bg4)}\n.a-st{width:14px;display:grid;place-items:center;flex:none}\n.a-rt{font-size:13px;font-weight:500}.a-rt.rd{font-weight:400;color:var(--tx2)}\n.a-time{font-size:11.5px;color:var(--tx3);white-space:nowrap}\n.a-sub{font-size:12px;color:var(--tx2);padding-left:22px}\n.a-pr{display:inline-flex;align-items:center;gap:3px;font-size:11.5px;color:var(--tx2);white-space:nowrap}\n.a-main{flex:1;min-width:0;background:var(--bg2);display:flex;flex-direction:column}\n.a-mh{height:46px;display:flex;align-items:center;gap:10px;padding:0 12px 0 20px;border-bottom:1px solid var(--line);flex:none}\n.a-mh .t{font-size:14px;font-weight:600}\n.a-pillst{display:inline-flex;align-items:center;gap:6px;height:22px;padding:0 8px;border-radius:11px;background:var(--ac-soft);color:var(--ac);font-size:12px;font-weight:500;white-space:nowrap}\n.a-scroll{flex:1;min-height:0;overflow:hidden;display:flex;justify-content:center;padding:18px 20px 0}\n.a-col{width:720px;display:flex;flex-direction:column;gap:12px}\n.a-user{align-self:flex-end;max-width:520px;display:flex;flex-direction:column;align-items:flex-end;gap:3px}\n.a-bub{background:var(--bg4);border-radius:12px 12px 4px 12px;padding:9px 13px;font-size:14px;line-height:1.5}\n.a-meta{font-size:11px;color:var(--tx3)}\n.a-line{display:flex;align-items:center;gap:7px;color:var(--tx2);font-size:12.5px;min-width:0}\n.a-line .ic{color:var(--tx3)}\n.a-prose{font-size:14px;line-height:1.6}\n.a-who{display:flex;align-items:center;gap:7px;font-size:12.5px;margin-bottom:4px}.a-who span{color:var(--tx3)}\n.a-team{background:var(--bg3);border-radius:10px;overflow:hidden}\n.a-team-h{display:flex;align-items:center;gap:8px;height:34px;padding:0 12px;font-size:12px;font-weight:500;color:var(--tx2);border-bottom:1px solid var(--line)}\n.a-call{display:flex;align-items:center;gap:12px;padding:9px 12px}\n.a-call+.a-call{border-top:1px solid var(--line)}\n.a-call-av{display:flex;align-items:center;gap:4px;color:var(--tx3);flex:none}\n.a-ct{font-size:13px;font-weight:500}\n.a-cs{font-size:12px;color:var(--tx2);margin-top:1px}\n.a-chip{display:inline-flex;align-items:center;gap:5px;height:20px;padding:0 7px;border-radius:5px;background:var(--bg4);font-size:11.5px;color:var(--tx2);white-space:nowrap;flex:none}\n.a-state{display:inline-flex;align-items:center;justify-content:flex-end;gap:5px;font-size:12px;width:52px;flex:none;white-space:nowrap;color:var(--tx2)}\n.a-state.ok{color:var(--ok)}\n.a-live{display:flex;align-items:center;gap:8px;font-size:12.5px}\n.a-dock{flex:none;display:flex;justify-content:center;padding:10px 20px 16px}\n.a-dock>div{width:720px}\n.a-shelf{display:flex;align-items:center;gap:6px;margin-bottom:8px;font-size:12px}\n.a-pill{display:inline-flex;align-items:center;gap:5px;height:24px;padding:0 9px;border-radius:6px;background:var(--bg3);color:var(--tx);white-space:nowrap}\n.a-pill .ic{color:var(--tx2)}\n.a-stat{display:inline-flex;align-items:center;gap:5px;color:var(--tx2);white-space:nowrap;margin-left:8px}\n.a-comp{background:var(--bg3);border-radius:12px;padding:12px 10px 8px 14px;box-shadow:0 0 0 1px var(--line)}\n.a-ph{color:var(--tx3);font-size:14px;height:36px}\n.a-agent{display:inline-flex;align-items:center;gap:6px;height:24px;padding:0 8px 0 3px;border-radius:12px;background:var(--bg4);font-size:12px;white-space:nowrap}\n.a-stop{width:28px;height:28px;border-radius:8px;background:var(--bad-soft);color:var(--bad);display:grid;place-items:center;flex:none}\n.a-stop .ic{fill:currentColor}\n/* A phone */\n.ap-h{height:52px;display:flex;align-items:center;gap:4px;padding:0 10px 0 18px;flex:none}\n.ap-h .ttl{font-size:22px;font-weight:650;letter-spacing:-.01em}\n.ap-ib{width:36px;height:36px;border-radius:18px;display:grid;place-items:center;color:var(--tx);flex:none}\n.ap-need{margin:4px 14px 6px;padding:11px 12px;border-radius:12px;background:var(--ac-soft);display:flex;align-items:center;gap:10px}\n.ap-need .t{font-size:14px;font-weight:600}.ap-need .s{font-size:12.5px;color:var(--tx2)}\n.ap-btn{height:30px;padding:0 13px;border-radius:15px;background:var(--ac);color:var(--ac-ink);font-size:13px;font-weight:600;display:grid;place-items:center;flex:none}\n.ap-sec{padding:14px 20px 4px;font-size:12px;font-weight:500;color:var(--tx3)}\n.ap-row{padding:9px 20px;display:flex;flex-direction:column;gap:2px}\n.ap-row .a-rt{font-size:15px}.ap-row .a-sub{font-size:13px;padding-left:22px}.ap-row .a-time{font-size:12px}\n.ap-tabs{flex:none;display:flex;border-top:1px solid var(--line);background:var(--bg1);padding:6px 6px 0}\n.ap-tab{flex:1;height:48px;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:3px;font-size:10.5px;font-weight:500;color:var(--tx3);position:relative}\n.ap-tab .ic{width:22px;height:22px}\n.ap-tab.on{color:var(--tx)}.ap-tab.on .ic{color:var(--ac)}\n.ap-tab .a-badge{top:2px;right:calc(50% - 20px)}\n.ap-th{height:54px;display:flex;align-items:center;gap:6px;padding:0 14px 0 6px;border-bottom:1px solid var(--line);flex:none}\n.ap-th .t{font-size:15px;font-weight:600}\n.ap-th .s{display:flex;align-items:center;gap:6px;font-size:12px;color:var(--tx2)}\n.ap-body{flex:1;min-height:0;overflow:hidden;padding:14px 16px 0;display:flex;flex-direction:column;gap:12px}\n.ap-body .a-bub{font-size:15px}.ap-body .a-prose{font-size:15px}.ap-body .a-user{max-width:310px}\n.ap-body .a-call{padding:10px 12px;gap:10px;align-items:flex-start}\n.ap-body .a-ct{font-size:14px}.ap-body .a-cs{font-size:12.5px;display:flex;align-items:center;gap:6px;margin-top:3px}\n.ap-shelf{flex:none;display:flex;gap:6px;padding:8px 0 8px 16px;font-size:12.5px;overflow:hidden;-webkit-mask:linear-gradient(90deg,#000 86%,transparent);mask:linear-gradient(90deg,#000 86%,transparent)}\n.ap-shelf .a-pill{height:28px;border-radius:14px;padding:0 11px;flex:none}\n.ap-comp{flex:none;margin:0 12px 6px;background:var(--bg3);border-radius:22px;box-shadow:0 0 0 1px var(--line);display:flex;align-items:center;gap:8px;padding:7px 7px 7px 12px;font-size:15px;color:var(--tx3)}\n.ap-comp .a-stop{width:32px;height:32px;border-radius:16px}\n';
M.cssPal =
  '\n.mk{--att:var(--ac);--att-ink:var(--ac-ink);--att-soft:var(--ac-soft);--run:var(--ac)}\n.mk[data-pal=caramel][data-th=dark]{--bg0:#111110;--bg1:#171615;--bg2:#1c1b19;--bg3:#252321;--bg4:#2d2b28;--line:rgba(255,255,255,.075);--tx:#eceae4;--tx2:#a39f96;--tx3:#757169;--ac:#dda765;--ac-ink:#201c17;--ac-soft:rgba(221,167,101,.14);--ok:#a5bc80;--bad:#e08a70;--bad-soft:rgba(224,138,112,.14);--warn:#dcb268}\n.mk[data-pal=caramel][data-th=light]{--bg0:#e8e6de;--bg1:#f1efe8;--bg2:#fbfaf6;--bg3:#ffffff;--bg4:#eae7de;--line:rgba(40,32,18,.1);--tx:#1f1e1a;--tx2:#67635a;--tx3:#958f84;--ac:#a2671f;--ac-ink:#fff;--ac-soft:rgba(162,103,31,.11);--ok:#55752c;--bad:#b4533a;--bad-soft:rgba(180,83,58,.1);--warn:#9a6d14}\n.mk[data-pal=ink][data-th=dark]{--bg0:#0d0d0d;--bg1:#131313;--bg2:#181818;--bg3:#212121;--bg4:#2a2a2a;--line:rgba(255,255,255,.08);--tx:#ededed;--tx2:#a1a1a1;--tx3:#707070;--ac:#f2f2f2;--ac-ink:#141414;--ac-soft:rgba(255,255,255,.09);--att:#e0aa68;--att-ink:#201c17;--att-soft:rgba(224,170,104,.14);--run:#c9c9c9;--ok:#9fbf86;--bad:#e5846e;--bad-soft:rgba(229,132,110,.14);--warn:#dcb268}\n.mk[data-pal=ink][data-th=light]{--bg0:#e9e9e9;--bg1:#f2f2f2;--bg2:#fcfcfc;--bg3:#ffffff;--bg4:#e9e9e9;--line:rgba(0,0,0,.1);--tx:#171717;--tx2:#616161;--tx3:#949494;--ac:#171717;--ac-ink:#fff;--ac-soft:rgba(0,0,0,.07);--att:#a2671f;--att-ink:#fff;--att-soft:rgba(162,103,31,.11);--run:#5c5c5c;--ok:#4d7430;--bad:#b84a30;--bad-soft:rgba(184,74,48,.1);--warn:#9a6d14}\n.mk[data-pal=iris][data-th=dark]{--bg0:#0e0f12;--bg1:#141519;--bg2:#191a1f;--bg3:#22242b;--bg4:#2b2d36;--line:rgba(255,255,255,.08);--tx:#ebecf0;--tx2:#9da0aa;--tx3:#6d707b;--ac:#a09ef7;--ac-ink:#15142e;--ac-soft:rgba(160,158,247,.15);--att:#e5b25d;--att-ink:#22190a;--att-soft:rgba(229,178,93,.14);--ok:#93c49a;--bad:#ef8a7a;--bad-soft:rgba(239,138,122,.14);--warn:#e5b25d}\n.mk[data-pal=iris][data-th=light]{--bg0:#e5e6ea;--bg1:#eff0f3;--bg2:#fafafc;--bg3:#ffffff;--bg4:#e5e6ec;--line:rgba(20,22,40,.1);--tx:#1a1b20;--tx2:#5e616c;--tx3:#9296a2;--ac:#5753d0;--ac-ink:#fff;--ac-soft:rgba(87,83,208,.1);--att:#a06400;--att-ink:#fff;--att-soft:rgba(160,100,0,.1);--ok:#3f7a48;--bad:#c2452f;--bad-soft:rgba(194,69,47,.1);--warn:#a06400}\n.mk[data-pal=azure][data-th=dark]{--bg0:#0e0f10;--bg1:#141516;--bg2:#191a1c;--bg3:#222325;--bg4:#2b2c2f;--line:rgba(255,255,255,.08);--tx:#eceded;--tx2:#9fa1a4;--tx3:#6f7174;--ac:#6eaaff;--ac-ink:#06172e;--ac-soft:rgba(110,170,255,.15);--att:#e5b25d;--att-ink:#22190a;--att-soft:rgba(229,178,93,.14);--ok:#93c49a;--bad:#ef8a7a;--bad-soft:rgba(239,138,122,.14);--warn:#e5b25d}\n.mk[data-pal=azure][data-th=light]{--bg0:#e7e8e9;--bg1:#f0f1f2;--bg2:#fbfbfc;--bg3:#ffffff;--bg4:#e7e8ea;--line:rgba(10,20,30,.1);--tx:#18191b;--tx2:#5e6165;--tx3:#93969a;--ac:#1c69d6;--ac-ink:#fff;--ac-soft:rgba(28,105,214,.1);--att:#a06400;--att-ink:#fff;--att-soft:rgba(160,100,0,.1);--ok:#3f7a48;--bad:#c2452f;--bad-soft:rgba(194,69,47,.1);--warn:#a06400}\n.mk[data-pal=tangerine][data-th=dark]{--bg0:#111010;--bg1:#171615;--bg2:#1c1b1a;--bg3:#262423;--bg4:#2f2c2a;--line:rgba(255,255,255,.075);--tx:#efece8;--tx2:#a7a29b;--tx3:#78736c;--ac:#ff9457;--ac-ink:#2a1203;--ac-soft:rgba(255,148,87,.15);--ok:#a5bc80;--bad:#f07f7f;--bad-soft:rgba(240,127,127,.14);--warn:#e2c15f}\n.mk[data-pal=tangerine][data-th=light]{--bg0:#e9e6e0;--bg1:#f2f0ea;--bg2:#fcfbf8;--bg3:#ffffff;--bg4:#ebe7df;--line:rgba(40,28,14,.1);--tx:#201d19;--tx2:#69635a;--tx3:#978f84;--ac:#c24f0c;--ac-ink:#fff;--ac-soft:rgba(194,79,12,.1);--ok:#55752c;--bad:#b3322f;--bad-soft:rgba(179,50,47,.1);--warn:#8f6a0c}\n.mk{--font:var(--sans)}\n.mk .spin{border-color:var(--run);border-right-color:transparent}\n.mk .udot{background:var(--att)}\n.mk .att{color:var(--att)}\n.a-need{color:var(--att)}\n.a-badge{background:var(--att);color:var(--att-ink)}\n.a-sec.need{color:var(--att)}\n.ap-need{background:var(--att-soft)}\n';
M.cssPage0 =
  '\n:root{--pg-fg:var(--geniro-fg,#1c1b19);--pg-mu:var(--geniro-muted,#6b675e);--pg-bd:var(--geniro-border,#d9d6cc);--pg-sf:var(--geniro-surface,#fff);--pg-sub:var(--geniro-subtle,#f1efe8);--pg-pr:var(--geniro-primary,#a66a22);--pg-prfg:var(--geniro-primary-fg,#fff)}\n.pg{font-family:var(--geniro-font,ui-sans-serif,system-ui,-apple-system,sans-serif);max-width:1320px;margin:0 auto;container-type:inline-size;color:var(--pg-fg);font-size:15px;line-height:1.55}\n.pg h1{font-size:24px;line-height:1.25;margin:0 0 6px;letter-spacing:-.01em}\n.pg h2{font-size:18px;line-height:1.3;margin:0 0 4px}\n.pg h3{font-size:14px;margin:0 0 6px}\n.pg p{margin:0}\n.pg .lead{color:var(--pg-mu);max-width:74ch}\n.pg section{margin-top:40px}\n.pg .eyebrow{font-size:12.5px;color:var(--pg-mu);margin-bottom:4px}\n.bar{display:flex;flex-wrap:wrap;gap:10px 16px;align-items:center;margin:22px 0 14px}\n.seg{display:inline-flex;border:1px solid var(--pg-bd);border-radius:10px;padding:3px;gap:2px;background:var(--pg-sub);max-width:100%;flex-wrap:wrap}\n.seg button{all:unset;box-sizing:border-box;cursor:pointer;padding:6px 13px;border-radius:7px;font-size:13.5px;font-weight:500;color:var(--pg-mu);white-space:nowrap}\n.seg button:hover{color:var(--pg-fg)}\n.seg button[aria-pressed=true]{background:var(--pg-sf);color:var(--pg-fg);box-shadow:0 0 0 1px var(--pg-bd)}\n.seg button:focus-visible{outline:2px solid var(--pg-pr);outline-offset:1px}\n.fit{width:100%;overflow:hidden;position:relative}\n.fit>div{transform-origin:0 0;position:absolute;left:0;top:0}\n.frame-cap{font-size:12.5px;color:var(--pg-mu);margin:8px 0 0}\n.under{display:grid;grid-template-columns:minmax(0,300px) minmax(0,300px) minmax(0,1fr);gap:28px;margin-top:28px;align-items:start}\n.under figure{margin:0}\n.why h3{margin-top:0}\n.why ul{margin:0 0 14px;padding-left:18px}\n.why li{margin:4px 0}\n.why .k{font-size:12.5px;color:var(--pg-mu);margin:12px 0 2px}\n@container (max-width:900px){.under{grid-template-columns:minmax(0,1fr) minmax(0,1fr)}.under .why{grid-column:1/-1}}\n@container (max-width:480px){.under{grid-template-columns:minmax(0,1fr)}.under figure{max-width:390px}}\n.mk.desk::after,.mk.phone::after{content:"";position:absolute;inset:0;border-radius:inherit;box-shadow:inset 0 0 0 1.5px rgba(128,128,128,.32);pointer-events:none;z-index:5}\n.before{display:grid;grid-template-columns:minmax(0,1.15fr) minmax(0,1fr);gap:28px;align-items:start}\n@container (max-width:860px){.before{grid-template-columns:minmax(0,1fr)}}\n.shots{display:grid;grid-template-columns:minmax(0,2.3fr) minmax(0,1fr);gap:12px;align-items:start}\n.shots figure{margin:0}\n.shots img{width:100%;height:auto;display:block;border-radius:8px;border:1px solid var(--pg-bd)}\n.shots figcaption{font-size:12px;color:var(--pg-mu);margin-top:5px}\n.find{margin:0;padding-left:20px}\n.find li{margin:0 0 9px}\n.find b{font-weight:600}\n.q{border:0;padding:0;margin:0 0 22px;min-width:0}\n.q legend{font-weight:600;padding:0;margin-bottom:6px}\n.opt{display:flex;gap:10px;align-items:flex-start;padding:6px 0;cursor:pointer}\n.opt input{margin-top:4px;flex:none}\n.opt .d{color:var(--pg-mu);font-size:13.5px;display:block}\n.rec{display:inline-block;font-size:11.5px;font-weight:600;color:var(--geniro-success,#55752c);border:1px solid currentColor;border-radius:9px;padding:0 7px;line-height:17px;margin-left:6px;white-space:nowrap;vertical-align:1px}\n.qs{display:grid;grid-template-columns:minmax(0,1fr) minmax(0,1fr);gap:0 40px}\n@container (max-width:760px){.qs{grid-template-columns:minmax(0,1fr)}}\n.pg textarea{width:100%;box-sizing:border-box;min-height:84px;font:inherit}\n.tour{margin:10px 0 0;padding:0;list-style:none;columns:2;column-gap:40px}\n@container (max-width:760px){.tour{columns:1}}\n.tour li{break-inside:avoid;display:flex;gap:12px;padding:7px 0;border-top:1px solid var(--pg-bd)}\n.tour .n{font-variant-numeric:tabular-nums;color:var(--pg-mu);width:20px;flex:none;text-align:right}\n.tour .d{color:var(--pg-mu);font-size:13.5px;display:block}\n.tour li.now .n,.tour li.now b{color:var(--pg-pr)}\n';
M.css1 =
  '\n.a-cmd{width:380px}\n.l-new{height:28px;border-radius:7px;background:var(--ac-soft);color:var(--ac);display:inline-flex;align-items:center;gap:1px;padding:0 3px 0 7px;flex:none;margin-left:4px}\n.l-qf{display:flex;gap:4px;padding:0 10px 6px 12px;flex:none}\n.l-q{height:24px;padding:0 9px;border-radius:12px;font-size:12px;font-weight:500;color:var(--tx2);display:inline-flex;align-items:center;gap:5px;white-space:nowrap;flex:none}\n.l-q.on{background:var(--bg4);color:var(--tx)}\n.l-q .n{color:var(--tx3);font-weight:400}\n.l-q.at .n{color:var(--att);font-weight:600}\n.l-gh{display:flex;align-items:center;gap:7px;height:28px;padding:0 10px 0 16px;margin-top:6px;font-size:12px;font-weight:600;color:var(--tx2);flex:none}\n.l-gh .ic{color:var(--tx3)}\n.l-gd{width:8px;height:8px;border-radius:50%;flex:none;display:block}\n.l-gh .n{font-weight:400;color:var(--tx3)}\n.l-more{padding:5px 16px 5px 38px;font-size:12px;color:var(--tx3)}\n.l-sys{margin-top:auto;border-top:1px solid var(--line);height:38px;display:flex;align-items:center;gap:8px;padding:0 16px;font-size:12px;color:var(--tx2);flex:none}\n.l-sys .ic{color:var(--tx3)}\n.l-rows{flex:1;min-height:0;overflow:hidden;display:flex;flex-direction:column}\n.mk .pin{color:var(--tx3)}\n.mk .gd{width:6px;height:6px;border-radius:50%;flex:none;display:block}\n.mk .acts{display:flex;gap:8px;color:var(--tx2)}\n.a-row.hov{background:var(--bg3)}\n.a-row.arch .a-rt{color:var(--tx2);font-weight:400}\n.n-wrap{flex:1;display:flex;flex-direction:column;align-items:center;justify-content:center;padding:0 24px 56px;min-height:0}\n.n-col{width:680px;max-width:100%}\n.n-h{font-size:22px;font-weight:600;letter-spacing:-.015em;text-align:center;margin-bottom:18px}\n.n-comp{background:var(--bg3);border-radius:14px;box-shadow:0 0 0 1px var(--line),0 1px 2px rgba(0,0,0,.12);padding:14px 10px 10px 16px}\n.n-ph{color:var(--tx3);font-size:14px;min-height:52px}\n.n-txt{font-size:14px;min-height:52px;line-height:1.5}\n.n-bar{display:flex;align-items:center;gap:2px 2px;flex-wrap:wrap;margin-left:-8px}\n.n-chip{display:inline-flex;align-items:center;gap:6px;height:28px;padding:0 8px;border-radius:7px;font-size:12.5px;color:var(--tx);white-space:nowrap;min-width:0}\n.n-chip.h{background:var(--bg4)}\n.n-chip .ic{color:var(--tx2)}\n.n-chip .sep{color:var(--tx3)}\n.n-chip .mut{color:var(--tx2)}\n.n-send{width:30px;height:30px;border-radius:9px;background:var(--ac);color:var(--ac-ink);display:grid;place-items:center;flex:none;margin-left:auto}\n.n-send.off{background:var(--bg4);color:var(--tx3)}\n.n-fa{display:flex;flex-wrap:wrap;gap:6px;margin-top:12px;justify-content:center}\n.n-fchip{display:inline-flex;align-items:center;gap:6px;height:26px;padding:0 10px;border-radius:13px;box-shadow:inset 0 0 0 1px var(--line);font-size:12.5px;color:var(--tx2);white-space:nowrap}\n.n-fchip .ic{color:var(--tx3)}\n.n-cfg-h{font-size:12px;color:var(--tx3);margin:28px 0 8px;display:flex;align-items:center}\n.n-cfgs{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:8px}\n.n-cfg{border-radius:10px;box-shadow:inset 0 0 0 1px var(--line);padding:9px 12px;min-width:0}\n.n-cfg .t{display:flex;align-items:center;gap:7px;font-size:13px;font-weight:500}\n.n-cfg .s{font-size:12px;color:var(--tx2);margin-top:1px}\n.n-note{display:flex;align-items:flex-start;gap:8px;margin-top:8px;padding:8px 12px;border-radius:9px;background:var(--att-soft);font-size:12.5px;color:var(--tx)}\n.n-note .ic{color:var(--warn);margin-top:1px}\n.n-att{display:flex;gap:10px;margin-bottom:12px;flex-wrap:wrap}\n.n-thumb{width:56px;height:56px;border-radius:8px;background:linear-gradient(135deg,var(--bg4),var(--bg2));box-shadow:inset 0 0 0 1px var(--line);position:relative;display:grid;place-items:center;color:var(--tx3)}\n.n-file{height:56px;border-radius:8px;box-shadow:inset 0 0 0 1px var(--line);padding:0 12px;display:flex;align-items:center;gap:9px;font-size:12.5px;position:relative}\n.n-file .s{color:var(--tx3);font-size:11.5px}\n.n-x{position:absolute;top:-5px;right:-5px;width:16px;height:16px;border-radius:8px;background:var(--bg4);color:var(--tx2);display:grid;place-items:center;box-shadow:0 0 0 1px var(--line)}\n.mn{background:var(--bg3);border-radius:10px;box-shadow:0 0 0 1px var(--line),0 12px 32px rgba(0,0,0,.3);padding:4px;font-size:13px}\n.mn-l{font-size:11.5px;color:var(--tx3);padding:7px 9px 3px;font-weight:500}\n.mn-i{min-height:30px;border-radius:6px;display:flex;align-items:center;gap:9px;padding:0 9px;color:var(--tx);min-width:0}\n.mn-i.on{background:var(--bg4)}\n.mn-i .ic{color:var(--tx2)}\n.mn-i .r{margin-left:auto;padding-left:12px;color:var(--tx3);font-size:12px;display:flex;align-items:center;gap:6px;white-space:nowrap}\n.mn-i.dis,.mn-i.dis .ic{color:var(--tx3)}\n.mn-i.dng,.mn-i.dng .ic{color:var(--bad)}\n.mn-sep{height:1px;background:var(--line);margin:4px 0}\n.mn-in{height:34px;display:flex;align-items:center;gap:8px;padding:0 9px;color:var(--tx3);border-bottom:1px solid var(--line);margin:-4px -4px 4px}\n.mn-two{display:flex;align-items:flex-start;gap:6px}\n.dlg{background:var(--bg2);border-radius:14px;box-shadow:0 0 0 1px var(--line),0 24px 60px rgba(0,0,0,.4);overflow:hidden}\n.dlg-in{height:48px;display:flex;align-items:center;gap:10px;padding:0 16px;border-bottom:1px solid var(--line);font-size:15px}\n.dlg-sec{font-size:11.5px;color:var(--tx3);font-weight:500;padding:10px 16px 4px}\n.dlg-r{padding:8px 16px;display:flex;gap:10px;align-items:flex-start}\n.dlg-r.on{background:var(--bg4)}\n.dlg-r .t{font-size:13px;font-weight:500}\n.dlg-r .s{font-size:12px;color:var(--tx2);margin-top:1px}\n.dlg-r mark{background:var(--att-soft);color:var(--att);border-radius:3px;padding:0 2px}\n.dlg-f{display:flex;align-items:center;gap:14px;height:34px;padding:0 16px;border-top:1px solid var(--line);font-size:11.5px;color:var(--tx3)}\n.mk.sp-b{border-radius:12px;position:relative}\n.sp-list{background:var(--bg1);padding:8px 0 10px}\n.sp-pad{background:var(--bg0);padding:20px}\n.sp-lbl{font-size:11.5px;color:var(--tx3);width:112px;white-space:nowrap;flex:none;padding-top:9px;text-align:right}\n.sp-rr{display:flex;gap:10px;align-items:flex-start}\n.sp-rr .a-row{width:268px;flex:none;margin:0}\n.sp-rr+.sp-rr{margin-top:2px}\n.empty{padding:34px 24px;text-align:center;color:var(--tx2);font-size:13px}\n.empty .ic{margin:0 auto 10px;color:var(--tx3);width:22px;height:22px}\n.scope{display:inline-flex;align-items:center;gap:5px;height:22px;padding:0 6px 0 8px;border-radius:11px;background:var(--bg4);font-size:11.5px;color:var(--tx);font-weight:500}\n.mk.tab{width:834px;height:1112px;background:var(--bg0);border-radius:26px;overflow:hidden;position:relative;display:flex;flex-direction:column}\n.tab-sb{height:26px;flex:none;display:flex;align-items:center;justify-content:space-between;padding:0 22px;font:600 12px/1 var(--sans);color:var(--tx)}\n.mk.tab .a-list{width:300px;border-radius:12px 0 0 0}\n.mk.tab .n-wrap{padding:0 20px 90px}\n.ap-qf{display:flex;gap:6px;padding:2px 14px 6px;flex:none;overflow:hidden}\n.ap-qf .l-q{height:30px;border-radius:15px;padding:0 12px;font-size:13.5px}\n.ap-gh{display:flex;align-items:center;gap:8px;padding:12px 20px 4px;font-size:12.5px;font-weight:600;color:var(--tx2)}\n.ap-gh .n{font-weight:400;color:var(--tx3)}\n.ap-nh{height:52px;display:flex;align-items:center;gap:4px;padding:0 14px 0 6px;flex:none}\n.ap-nh .t{font-size:16px;font-weight:600}\n.ap-start{flex:1;min-height:0;overflow:hidden;padding:8px 16px 0;display:flex;flex-direction:column}\n.ap-start .n-h{font-size:24px;text-align:left;margin:8px 4px 14px}\n.ap-start .lab{font-size:12.5px;color:var(--tx3);margin:16px 4px 8px}\n.ap-start .n-fa{justify-content:flex-start;margin-top:0}\n.ap-start .n-fchip{height:32px;border-radius:16px;font-size:14px;padding:0 13px}\n.ap-start .n-cfgs{grid-template-columns:minmax(0,1fr);gap:8px}\n.ap-start .n-cfg{padding:11px 14px}.ap-start .n-cfg .t{font-size:15px}.ap-start .n-cfg .s{font-size:13px}\n.ap-dock{flex:none;margin:0 10px 6px;background:var(--bg3);border-radius:20px;box-shadow:0 0 0 1px var(--line);padding:12px 8px 8px 14px}\n.ap-dock .n-ph{font-size:16px;min-height:30px}\n.ap-sum{display:flex;align-items:center;gap:8px;min-width:0}\n.ap-sumc{display:flex;align-items:center;gap:6px;height:32px;padding:0 10px;border-radius:16px;background:var(--bg4);font-size:13.5px;min-width:0;flex:0 1 auto}\n.ap-sumc .ic{color:var(--tx2)}\n.ap-dock .n-send{width:34px;height:34px;border-radius:17px}\n.ap-dim{position:absolute;inset:0;background:rgba(0,0,0,.5);z-index:2}\n.ap-sheet{position:absolute;left:0;right:0;bottom:0;background:var(--bg2);border-radius:20px 20px 0 0;z-index:3;padding:8px 0 0;box-shadow:0 -10px 40px rgba(0,0,0,.35)}\n.ap-grab{width:36px;height:5px;border-radius:3px;background:var(--bg4);margin:0 auto 8px;display:block}\n.ap-sh{display:flex;align-items:center;padding:4px 20px 8px;font-size:17px;font-weight:600}\n.ap-sr{display:flex;align-items:center;gap:12px;min-height:48px;padding:0 20px;font-size:15.5px}\n.ap-sr+.ap-sr{box-shadow:inset 0 1px 0 var(--line)}\n.ap-sr>.ic{color:var(--tx2)}\n.ap-sr .v{margin-left:auto;color:var(--tx2);display:flex;align-items:center;gap:6px;min-width:0}\n.ap-sr .v .ic{color:var(--tx3)}\n.ap-done{margin:10px 16px 4px;height:46px;border-radius:13px;background:var(--ac);color:var(--ac-ink);font-size:16px;font-weight:600;display:grid;place-items:center}\n';
M.statusBar =
  '<div class="sb"><span>9:41</span><span class="row"><i data-lucide="signal" class="ic s"></i><i data-lucide="wifi" class="ic s"></i><i data-lucide="battery-full" class="ic l"></i></span></div>';
M.homeBar = '<div class="home"><i></i></div>';
M.nav = [
  ['message-square', 'Chats', 3],
  ['radio-tower', 'Command', 0],
  ['users-round', 'Teams', 0],
  ['square-kanban', 'Tasks', 0],
  ['folder-git-2', 'Projects', 0],
  ['book-open', 'Knowledge', 0],
  ['chart-column', 'Stats', 0],
];
M.st = (s) =>
  ({
    q: ic('message-circle-question', 's att'),
    run: '<span class="spin"></span>',
    fail: ic('circle-x', 's bad'),
    unread: '<span class="udot"></span>',
    done: ic('check', 's fa'),
    stop: ic('circle-stop', 's fa'),
    name: ic('sparkles', 's fa'),
  })[s];
M.R = {
  'r1': {
    's': 'run',
    't': 'Checkout: retry failed payments',
    'sub': 'Dev Team · Mira is compacting…',
    'time': '2h 14m',
    'pr': '#482',
    'g': 'atlas',
    'on': false,
  },
  'r2': {
    's': 'q',
    't': 'Fix the login redirect loop',
    'sub': 'claude · asks which fix to take',
    'time': '6m',
    'g': 'atlas',
    'on': false,
  },
  'r3': {
    's': 'done',
    't': 'Refactor the crawler queue',
    'sub': 'Dev Team · Merged',
    'time': '3h',
    'pr': '#479',
    'g': 'atlas',
  },
  'r4': {
    's': 'run',
    't': 'Migrate billing webhooks to v2',
    'sub': 'codex · running the test suite',
    'time': '12m',
    'g': 'geniro',
  },
  'r5': {
    's': 'fail',
    't': 'Flaky e2e on Safari',
    'sub': 'cursor · run interrupted',
    'time': '1h',
    'g': 'geniro',
  },
  'r6': {
    's': 'unread',
    't': 'Draft release notes 4.12',
    'sub': 'claude · Notes are ready for review',
    'time': '20m',
  },
  'r7': {
    's': 'done',
    't': 'Audit token usage per team',
    'sub': 'claude · Report saved',
    'time': 'Yesterday',
    'pin': true,
  },
  'r8': {
    's': 'done',
    't': 'Seed data for the demo stand',
    'sub': 'codex · Done',
    'time': 'Mon',
  },
};
M.row = (c, o = {}) => {
  const h = rowSrc(c, o);
  return o.arch && o.hov
    ? h.replace(
        'data-lucide="archive" class="ic s"',
        'data-lucide="archive-restore" class="ic s"',
      )
    : h;
};
M.gh = (name, color, n, cls = 'l-gh') =>
  `<div class="${cls}">${ic('chevron-down', 'xs')}<i class="l-gd" style="background:${color}"></i><span class="tr">${name}</span><span class="n num">${n}</span></div>`;
M.qf = (cls = 'l-qf') =>
  `<div class="${cls}"><span class="l-q on">All</span><span class="l-q at">Needs you <span class="n num">3</span></span><span class="l-q">Working <span class="n num">2</span></span></div>`;
M.listBody = (v, o = {}) => {
  const rc = o.cls || 'a-row',
    gc = o.gcls || 'l-gh',
    sc = o.scls || 'a-sec';
  const r = (k) => M.row(R[k], { cls: rc });
  if (v === 'status')
    return `<div class="${sc} need">Needs you <span class="num">3</span></div>${['r2', 'r5', 'r6'].map((k) => M.row(R[k], { cls: rc, dot: true })).join('')}<div class="${sc}">Working <span class="num">2</span></div>${['r1', 'r4'].map((k) => M.row(R[k], { cls: rc, dot: true })).join('')}<div class="${sc}">Recent</div>${['r3', 'r7', 'r8'].map((k) => M.row(R[k], { cls: rc, dot: true })).join('')}`;
  return `${M.gh('Atlas', GC.atlas, 3, gc)}${r('r1')}${r('r2')}${r('r3')}${M.gh('Geniro app', GC.geniro, 2, gc)}${r('r4')}${r('r5')}<div class="${gc}">${ic('chevron-down', 'xs')}<span class="tr">Ungrouped</span><span class="n num">7</span></div>${r('r6')}${r('r7')}${r('r8')}`;
};
M.listHead =
  '<div class="a-lh"><b class="grow">Chats</b><span class="a-ib"><i data-lucide="list-filter" class="ic "></i></span><span class="a-ib"><i data-lucide="ellipsis" class="ic "></i></span><span class="l-new"><i data-lucide="square-pen" class="ic "></i><i data-lucide="chevron-down" class="ic xs"></i></span></div>';
M.list = (v) =>
  `<div class="a-list" data-list="${v}"${v === 'status' ? ' hidden' : ''}>${M.listHead}${v === 'stable' ? M.qf() : ''}<div class="l-rows">${M.listBody(v)}${v === 'stable' ? '<div class="l-more">Show 4 more</div>' : ''}</div><div class="l-sys">${ic('chevron-right', 'xs')}${ic('scan-search', 's')}<span class="grow">System</span><span class="num fa">2</span></div></div>`;
M.titleBar =
  '<div class="a-tb"><span class="lights"><i></i><i></i><i></i></span><div class="a-cmd"><i data-lucide="search" class="ic s"></i><span class="grow">Search chats, teams, tasks…</span><span class="kbd">⌘K</span></div><div class="a-tbr"><span class="a-need"><i data-lucide="message-circle-question" class="ic s"></i>3 need you <span class="kbd">⌘J</span></span><i data-lucide="layers" class="ic "></i><i data-lucide="activity" class="ic "></i></div></div>';
M.rail =
  '<div class="a-rail"><div class="a-ni on"><i data-lucide="message-square" class="ic "></i><span>Chats</span><span class="a-badge">3</span></div><div class="a-ni "><i data-lucide="radio-tower" class="ic "></i><span>Command</span></div><div class="a-ni "><i data-lucide="users-round" class="ic "></i><span>Teams</span></div><div class="a-ni "><i data-lucide="square-kanban" class="ic "></i><span>Tasks</span></div><div class="a-ni "><i data-lucide="folder-git-2" class="ic "></i><span>Projects</span></div><div class="a-ni "><i data-lucide="book-open" class="ic "></i><span>Knowledge</span></div><div class="a-ni "><i data-lucide="chart-column" class="ic "></i><span>Stats</span></div><span class="grow"></span><div class="a-ni"><i data-lucide="settings" class="ic "></i><span>Settings</span></div></div>';
M.chips = (o = {}) =>
  `${ic('paperclip', 'mu')}<span style="width:6px"></span>${o.team ? `<span class="n-chip"><span class="avs" style="--avs-ring:var(--bg3)">${av('m')}${av('k')}${av('t')}</span>Dev Team ${ic('chevron-down', 'xs fa')}</span>` : `<span class="n-chip ${o.hTarget ? 'h' : ''}">${ic('bot', 's')}claude ${ic('chevron-down', 'xs fa')}</span>`}<span class="n-chip"><i class="l-gd" style="background:${GC.atlas}"></i>Atlas ${ic('x', 'xs fa')}</span><span class="n-chip">${ic('folder', 's')}atlas-web <span class="sep">·</span> ${ic('git-branch', 's')}main ${ic('chevron-down', 'xs fa')}</span>${o.team ? '' : `<span class="n-chip">${ic('id-card', 's')}Work ${ic('chevron-down', 'xs fa')}</span><span class="n-chip ${o.hModel ? 'h' : ''}">${ic('sparkles', 's')}default model ${ic('chevron-down', 'xs fa')}</span>`}`;
M.fast =
  '<div class="n-fa"><span class="n-fchip"><i data-lucide="zap" class="ic xs"></i>Review the pull request</span><span class="n-fchip"><i data-lucide="zap" class="ic xs"></i>Write tests for the change</span><span class="n-fchip"><i data-lucide="zap" class="ic xs"></i>Explain this module</span><span class="n-fchip"><i data-lucide="pencil" class="ic xs"></i>Edit</span></div>';
M.cfgs = (n = 3) =>
  `<div class="n-cfgs">${[
    ['Atlas · main', GC.atlas, 'Dev Team · atlas-web'],
    ['Atlas · release', GC.atlas, 'claude · atlas-web · release/4.12'],
    ['Geniro app · main', GC.geniro, 'codex · geniro-app'],
  ]
    .slice(0, n)
    .map(
      ([t, c, s]) =>
        `<div class="n-cfg"><div class="t"><i class="l-gd" style="background:${c}"></i><span class="tr">${t}</span></div><div class="s tr">${s}</div></div>`,
    )
    .join('')}</div>`;
M.newChat =
  '<div class="n-wrap"><div class="n-col"><div class="n-h">What are we building?</div>\n<div class="n-comp"><div class="n-txt">Retries for failed card payments double-charge some customers. Find the cause, fix it and cover it with tests.</div><div class="n-bar"><i data-lucide="paperclip" class="ic mu"></i><span style="width:6px"></span><span class="n-chip "><i data-lucide="bot" class="ic s"></i>claude <i data-lucide="chevron-down" class="ic xs fa"></i></span><span class="n-chip"><i class="l-gd" style="background:#7ba4d8"></i>Atlas <i data-lucide="x" class="ic xs fa"></i></span><span class="n-chip"><i data-lucide="folder" class="ic s"></i>atlas-web <span class="sep">·</span> <i data-lucide="git-branch" class="ic s"></i>main <i data-lucide="chevron-down" class="ic xs fa"></i></span><span class="n-chip"><i data-lucide="id-card" class="ic s"></i>Work <i data-lucide="chevron-down" class="ic xs fa"></i></span><span class="n-chip "><i data-lucide="sparkles" class="ic s"></i>default model <i data-lucide="chevron-down" class="ic xs fa"></i></span><span class="n-send"><i data-lucide="arrow-up" class="ic "></i></span></div></div>\n<div class="n-fa"><span class="n-fchip"><i data-lucide="zap" class="ic xs"></i>Review the pull request</span><span class="n-fchip"><i data-lucide="zap" class="ic xs"></i>Write tests for the change</span><span class="n-fchip"><i data-lucide="zap" class="ic xs"></i>Explain this module</span><span class="n-fchip"><i data-lucide="pencil" class="ic xs"></i>Edit</span></div>\n<div class="n-cfg-h"><span class="grow">Saved configurations</span><span>All configurations</span></div><div class="n-cfgs"><div class="n-cfg"><div class="t"><i class="l-gd" style="background:#7ba4d8"></i><span class="tr">Atlas · main</span></div><div class="s tr">Dev Team · atlas-web</div></div><div class="n-cfg"><div class="t"><i class="l-gd" style="background:#7ba4d8"></i><span class="tr">Atlas · release</span></div><div class="s tr">claude · atlas-web · release/4.12</div></div><div class="n-cfg"><div class="t"><i class="l-gd" style="background:#b294d3"></i><span class="tr">Geniro app · main</span></div><div class="s tr">codex · geniro-app</div></div></div>\n</div></div>';
M.desk1 = (pal, th) =>
  `<div class="mk desk" data-dir="a" data-pal="${pal}" data-th="${th}" role="img" aria-label="Десктоп: список чатов и экран нового чата">${M.titleBar}<div class="a-body">${M.rail}${M.list('stable')}${M.list('status')}<div class="a-main"><div class="a-mh"><span class="t">New chat</span></div>${M.newChat}</div></div></div>`;
M.tab1 = (pal, th) =>
  `<div class="mk tab" data-dir="a" data-pal="${pal}" data-th="${th}" role="img" aria-label="Планшет: список чатов и экран нового чата"><div class="tab-sb"><span>9:41</span><span class="row" style="gap:5px">${ic('wifi', 's')}${ic('battery-full')}</span></div><div class="a-body">${M.rail}${M.list('stable')}${M.list('status')}<div class="a-main"><div class="a-mh"><span class="t">New chat</span></div><div class="n-wrap"><div class="n-col"><div class="n-h">What are we building?</div><div class="n-comp"><div class="n-ph">Message the agent…</div><div class="n-bar">${M.chips()}<span class="n-send off">${ic('arrow-up')}</span></div></div>${M.fast}</div></div></div></div></div>`;
M.tabs5 =
  '<div class="ap-tabs"><div class="ap-tab on"><i data-lucide="message-square" class="ic "></i><span>Chats</span><span class="a-badge">3</span></div><div class="ap-tab "><i data-lucide="radio-tower" class="ic "></i><span>Command</span></div><div class="ap-tab "><i data-lucide="square-kanban" class="ic "></i><span>Tasks</span></div><div class="ap-tab "><i data-lucide="users-round" class="ic "></i><span>Teams</span></div><div class="ap-tab "><i data-lucide="ellipsis" class="ic "></i><span>More</span></div></div><div style="background:var(--bg1)"><div class="home"><i></i></div></div>';
M.phoneList1 = (
  pal,
  th,
) => `<div class="mk phone" data-dir="a" data-pal="${pal}" data-th="${th}" role="img" aria-label="Телефон: список чатов">${M.statusBar}
<div class="ap-h"><span class="ttl grow">Chats</span><span class="ap-ib">${ic('search', 'l')}</span><span class="ap-ib">${ic('ellipsis', 'l')}</span><span class="ap-ib" style="background:var(--ac-soft);color:var(--ac)">${ic('square-pen', 'l')}</span></div>
<div data-list="stable" style="display:contents">${M.qf('ap-qf')}<div class="l-rows">${M.listBody('stable', { cls: 'ap-row', gcls: 'ap-gh' })}</div></div>
<div data-list="status" hidden style="display:none"><div class="l-rows">${M.listBody('status', { cls: 'ap-row', scls: 'ap-sec' })}</div></div>
${M.tabs5}</div>`;
M.phoneNew1 = (
  pal,
  th,
  sheet,
) => `<div class="mk phone" data-dir="a" data-pal="${pal}" data-th="${th}" role="img" aria-label="Телефон: ${sheet ? 'настройка запуска' : 'новый чат'}">${M.statusBar}
<div class="ap-nh"><span class="ap-ib">${ic('chevron-left', 'l')}</span><span class="t grow">New chat</span></div>
<div class="ap-start"><div class="n-h">What are we building?</div>
<div class="lab">Fast actions</div><div class="n-fa"><span class="n-fchip">${ic('zap', 'xs')}Review the pull request</span><span class="n-fchip">${ic('zap', 'xs')}Write tests</span><span class="n-fchip">${ic('zap', 'xs')}Explain this module</span></div>
<div class="lab">Saved configurations</div>${M.cfgs(3)}</div>
<div class="ap-dock"><div class="n-ph">Message the agent…</div><div class="ap-sum">${ic('paperclip', 'l mu')}<span class="ap-sumc">${ic('bot', 's')}<span class="tr">claude · atlas-web · main</span>${ic('chevron-down', 'xs fa')}</span><span class="grow"></span><span class="n-send off">${ic('arrow-up')}</span></div></div>
${M.homeBar}
${
  sheet
    ? `<div class="ap-dim"></div><div class="ap-sheet"><i class="ap-grab"></i><div class="ap-sh"><span class="grow">Run setup</span></div>
${[
  ['bot', 'Agent or team', 'claude'],
  ['folder-git-2', 'Project', 'Atlas'],
  ['folder', 'Folder', 'atlas-web'],
  ['git-branch', 'Branch', 'main'],
  ['id-card', 'Profile', 'Work'],
  ['sparkles', 'Model', 'default'],
  ['shield-check', 'Approval', 'ask'],
  ['gauge', 'Effort', 'default'],
  ['minimize-2', 'Auto-compact', 'off'],
]
  .map(
    ([i, l, v]) =>
      `<div class="ap-sr">${ic(i)}<span>${l}</span><span class="v"><span class="tr">${v}</span>${ic('chevron-right', 's')}</span></div>`,
  )
  .join('')}
<div class="ap-done">Done</div>${M.homeBar}</div>`
    : ''
}</div>`;
M.specs = (pal, th) =>
  specsSrc(pal, th)
    .replace('flex-basis:404px', 'flex-basis:430px')
    .replace(
      'data-w="404" style="max-width:404px"><div style="width:404px"',
      'data-w="430" style="max-width:430px"><div style="width:430px"',
    )
    .replace(
      `<span class="grow"></span><span class="fa" style="font-size:12px;white-space:nowrap;margin-right:8px">First message goes to Mira · Manager</span><span class="n-send off" style="margin-left:0">`,
      `<span class="n-chip mut" style="margin-left:auto">first to ${av('m')} Mira</span><span class="n-send off" style="margin-left:4px">`,
    )
    .replace(
      'Цель — команда: чипы CLI не показываются, справа сказано, кому уйдёт первое сообщение.',
      'Цель — команда: чипов профиля и модели нет (их задаёт команда), справа видно, кому уйдёт первое сообщение.',
    );
M.cssPage1 =
  '\n:root{--pg-fg:var(--geniro-fg,#1c1b19);--pg-mu:var(--geniro-muted,#6b675e);--pg-bd:var(--geniro-border,#d9d6cc);--pg-sf:var(--geniro-surface,#fff);--pg-sub:var(--geniro-subtle,#f1efe8);--pg-pr:var(--geniro-primary,#a66a22);--pg-prfg:var(--geniro-primary-fg,#fff)}\n.pg{font-family:var(--geniro-font,ui-sans-serif,system-ui,-apple-system,sans-serif);max-width:1320px;margin:0 auto;container-type:inline-size;color:var(--pg-fg);font-size:15px;line-height:1.55}\n.pg h1{font-size:24px;line-height:1.25;margin:0 0 6px;letter-spacing:-.01em}\n.pg h2{font-size:18px;line-height:1.3;margin:0 0 4px}\n.pg h3{font-size:14px;margin:0 0 6px}\n.pg p{margin:0}\n.pg .lead{color:var(--pg-mu);max-width:74ch}\n.pg section{margin-top:40px}\n.pg .eyebrow{font-size:12.5px;color:var(--pg-mu);margin-bottom:4px}\n.bar{display:flex;flex-wrap:wrap;gap:10px 16px;align-items:center;margin:22px 0 14px}\n.seg{display:inline-flex;border:1px solid var(--pg-bd);border-radius:10px;padding:3px;gap:2px;background:var(--pg-sub);max-width:100%;flex-wrap:wrap}\n.seg button{all:unset;box-sizing:border-box;cursor:pointer;padding:6px 13px;border-radius:7px;font-size:13.5px;font-weight:500;color:var(--pg-mu);white-space:nowrap}\n.seg button:hover{color:var(--pg-fg)}\n.seg button[aria-pressed=true]{background:var(--pg-sf);color:var(--pg-fg);box-shadow:0 0 0 1px var(--pg-bd)}\n.seg button:focus-visible{outline:2px solid var(--pg-pr);outline-offset:1px}\n.fit{width:100%;overflow:hidden;position:relative}\n.fit>div{transform-origin:0 0;position:absolute;left:0;top:0}\n.frame-cap{font-size:12.5px;color:var(--pg-mu);margin:8px 0 0}\n.under{display:grid;grid-template-columns:minmax(0,300px) minmax(0,300px) minmax(0,1fr);gap:28px;margin-top:28px;align-items:start}\n.under figure{margin:0}\n.why h3{margin-top:0}\n.why ul{margin:0 0 14px;padding-left:18px}\n.why li{margin:4px 0}\n.why .k{font-size:12.5px;color:var(--pg-mu);margin:12px 0 2px}\n@container (max-width:900px){.under{grid-template-columns:minmax(0,1fr) minmax(0,1fr)}.under .why{grid-column:1/-1}}\n@container (max-width:480px){.under{grid-template-columns:minmax(0,1fr)}.under figure{max-width:390px}}\n.mk.desk::after,.mk.phone::after{content:"";position:absolute;inset:0;border-radius:inherit;box-shadow:inset 0 0 0 1.5px rgba(128,128,128,.32);pointer-events:none;z-index:5}\n.before{display:grid;grid-template-columns:minmax(0,1.15fr) minmax(0,1fr);gap:28px;align-items:start}\n@container (max-width:860px){.before{grid-template-columns:minmax(0,1fr)}}\n.shots{display:grid;grid-template-columns:minmax(0,2.3fr) minmax(0,1fr);gap:12px;align-items:start}\n.shots figure{margin:0}\n.shots img{width:100%;height:auto;display:block;border-radius:8px;border:1px solid var(--pg-bd)}\n.shots figcaption{font-size:12px;color:var(--pg-mu);margin-top:5px}\n.find{margin:0;padding-left:20px}\n.find li{margin:0 0 9px}\n.find b{font-weight:600}\n.q{border:0;padding:0;margin:0 0 22px;min-width:0}\n.q legend{font-weight:600;padding:0;margin-bottom:6px}\n.opt{display:flex;gap:10px;align-items:flex-start;padding:6px 0;cursor:pointer}\n.opt input{margin-top:4px;flex:none}\n.opt .d{color:var(--pg-mu);font-size:13.5px;display:block}\n.rec{display:inline-block;font-size:11.5px;font-weight:600;color:var(--geniro-success,#55752c);border:1px solid currentColor;border-radius:9px;padding:0 7px;line-height:17px;margin-left:6px;white-space:nowrap;vertical-align:1px}\n.qs{display:grid;grid-template-columns:minmax(0,1fr) minmax(0,1fr);gap:0 40px}\n@container (max-width:760px){.qs{grid-template-columns:minmax(0,1fr)}}\n.pg textarea{width:100%;box-sizing:border-box;min-height:84px;font:inherit}\n.tour{margin:10px 0 0;padding:0;list-style:none;columns:2;column-gap:40px}\n@container (max-width:760px){.tour{columns:1}}\n.tour li{break-inside:avoid;display:flex;gap:12px;padding:7px 0;border-top:1px solid var(--pg-bd)}\n.tour .n{font-variant-numeric:tabular-nums;color:var(--pg-mu);width:20px;flex:none;text-align:right}\n.tour .d{color:var(--pg-mu);font-size:13.5px;display:block}\n.tour li.now .n,.tour li.now b{color:var(--pg-pr)}\n\n.pg [hidden]{display:none!important}\n.dc{display:contents}\n.seg .sw{display:inline-block;width:9px;height:9px;border-radius:50%;margin-right:7px;vertical-align:0}\n.barl{font-size:12.5px;color:var(--pg-mu);margin-right:-6px}\n.stage2{display:grid;grid-template-columns:minmax(0,1.62fr) repeat(3,minmax(0,1fr));gap:24px;margin-top:28px;align-items:start}\n.stage2 figure{margin:0}\n@container (max-width:1000px){.stage2{grid-template-columns:repeat(3,minmax(0,1fr))}.stage2 .tabf{grid-column:1/-1;max-width:600px}}\n@container (max-width:560px){.stage2{grid-template-columns:minmax(0,1fr)}.stage2 figure{max-width:390px}}\n.sph{font-size:14px;margin:26px 0 10px}\n.spx{display:flex;flex-wrap:wrap;gap:22px 24px;align-items:flex-start}\n.sp{margin:0;flex-grow:0;flex-shrink:1;min-width:0;max-width:100%}\n.sp figcaption{max-width:100%}\n.chg{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:18px 40px;margin-top:14px}\n@container (max-width:760px){.chg{grid-template-columns:minmax(0,1fr)}}\n.chg h3{margin:0 0 4px}\n.chg p{color:var(--pg-mu);font-size:14px}\n.shots3{display:grid;grid-template-columns:minmax(0,2.6fr) minmax(0,1fr) minmax(0,1fr);gap:12px;align-items:start;max-width:980px}\n.shots3 figure{margin:0}\n.shots3 img{width:100%;height:auto;display:block;border-radius:8px;border:1px solid var(--pg-bd)}\n.shots3 figcaption{font-size:12px;color:var(--pg-mu);margin-top:5px}\n.picked{display:flex;flex-wrap:wrap;gap:6px 8px;margin:14px 0 0}\n.picked span{font-size:12.5px;border:1px solid var(--pg-bd);border-radius:999px;padding:2px 10px;white-space:nowrap;color:var(--pg-mu)}\n.picked b{color:var(--pg-fg);font-weight:600}\n';
M.script1 =
  "(function(){\nvar userTheme=false;\nfunction fitAll(){document.querySelectorAll('.fit').forEach(function(f){var inner=f.firstElementChild,w=+f.dataset.w,cw=f.clientWidth;if(!cw)return;var h=f.dataset.h?+f.dataset.h:inner.offsetHeight;var s=Math.min(1,cw/w);inner.style.transform='scale('+s+')';f.style.height=Math.round(h*s)+'px';f.style.aspectRatio='auto';});}\nfunction press(attr,v){document.querySelectorAll('['+attr+']').forEach(function(b){b.setAttribute('aria-pressed',String(b.getAttribute(attr)===v));});}\nfunction setTheme(t){document.querySelectorAll('.mk').forEach(function(m){m.dataset.th=t;});press('data-setth',t);}\nfunction setPal(p){document.querySelectorAll('.mk').forEach(function(m){m.dataset.pal=p;});press('data-setpal',p);}\nfunction setList(v){document.querySelectorAll('[data-list]').forEach(function(e){e.hidden=e.dataset.list!==v;});press('data-setlist',v);}\nfunction hostDark(){try{if(window.geniro&&geniro.theme)return !!geniro.theme().dark;}catch(e){}return window.matchMedia('(prefers-color-scheme: dark)').matches;}\ndocument.addEventListener('click',function(e){var b=e.target.closest('[data-setpal]');if(b)setPal(b.dataset.setpal);var t=e.target.closest('[data-setth]');if(t){userTheme=true;setTheme(t.dataset.setth);}var l=e.target.closest('[data-setlist]');if(l)setList(l.dataset.setlist);});\nwindow.addEventListener('geniro:theme',function(){if(!userTheme)setTheme(hostDark()?'dark':'light');});\nwindow.addEventListener('resize',fitAll);\nif(window.ResizeObserver){var ro=new ResizeObserver(fitAll);document.querySelectorAll('.fit').forEach(function(f){ro.observe(f);ro.observe(f.firstElementChild);});}\nif(window.lucide&&lucide.createIcons)lucide.createIcons();\nsetTheme(hostDark()?'dark':'light');setPal('ink');setList('stable');fitAll();\nif(document.fonts&&document.fonts.ready)document.fonts.ready.then(fitAll);\n})();";
M.page1 = (
  pal = 'ink',
  th = 'dark',
) => `<!doctype html><html lang="ru"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>Редизайн Geniro — шаг 1</title>
<link href="https://fonts.googleapis.com/css2?family=Inter:wght@400;500;600;700&family=JetBrains+Mono:wght@400;500&display=swap" rel="stylesheet">
<script src="https://cdn.jsdelivr.net/npm/lucide@1.52.0/dist/umd/lucide.min.js"></script>
<style>${M.cssPage1}${M.cssBase}${M.cssALayout}${M.cssPal}${M.css1}</style></head><body><div class="pg">
<div class="eyebrow">Редизайн Geniro · шаг 1 из 13</div>
<h1>Chats: список и новый чат</h1>
<p class="lead">Ваш выбор из шага 0 применён. Ниже один экран на десктопе, планшете и телефоне, затем каждое состояние по отдельности. Переключайте палитру, тему и вид списка — меняются все макеты сразу. Десктоп удобнее смотреть на весь экран.</p>
<div class="picked"><span>Направление <b>A · Calm</b></span><span>Десктоп <b>узкая колонка с подписями</b></span><span>Телефон <b>5 вкладок</b></span><span>Плотность <b>13 / 14px</b></span><span>Акцент <b>выбираем здесь</b></span></div>
<div class="bar"><div class="seg" role="group" aria-label="Палитра">${[
  ['ink', 'Ink', '#e0aa68'],
  ['caramel', 'Caramel', '#dda765'],
  ['iris', 'Iris', '#a09ef7'],
  ['azure', 'Azure', '#6eaaff'],
  ['tangerine', 'Tangerine', '#ff9457'],
]
  .map(
    ([k, l, c]) =>
      `<button type="button" data-setpal="${k}" aria-pressed="${k === pal}"><i class="sw" style="background:${c}"></i>${l}</button>`,
  )
  .join('')}</div>
<div class="seg" role="group" aria-label="Тема макета"><button type="button" data-setth="dark" aria-pressed="true">Тёмная</button><button type="button" data-setth="light" aria-pressed="false">Светлая</button></div>
<div class="seg" role="group" aria-label="Вид списка"><button type="button" data-setlist="stable" aria-pressed="true">Порядок ваш + фильтры</button><button type="button" data-setlist="status" aria-pressed="false">Секции по статусу</button></div></div>
<div class="fit" data-w="1280" data-h="800" style="max-width:1280px;aspect-ratio:1280/800"><div>${M.desk1(pal, th)}</div></div>
<p class="frame-cap">Десктоп, окно 1280 × 800. Данные синтетические.</p>
<div class="stage2">
${fig(834, 1112, M.tab1(pal, th), 'Планшет 834 × 1112: те же колонки, чипы композера переносятся', 'tabf')}
${fig(390, 844, M.phoneList1(pal, th).replace('style="display:contents"', 'class="dc"').replace('hidden style="display:none"', 'hidden class="dc"'), 'Телефон · список чатов')}
${fig(390, 844, M.phoneNew1(pal, th, false), 'Телефон · новый чат: композер внизу, настройка — одна строка')}
${fig(390, 844, M.phoneNew1(pal, th, true), 'Телефон · настройка запуска — лист снизу')}
</div>

<section><h2>Что изменилось и почему</h2><p class="lead">По вашим словам о текущем интерфейсе: «не современный, сложный, по-разному выглядит на разных экранах, иногда перегружен».</p>
<div class="chg">
<div><h3>Перегружен → меньше на экране</h3><p>Строка чата — 2 строки вместо 4: в окно входит около 14 чатов вместо 9. В шапке списка 3 действия вместо 6. Статус — один значок слева; зелёное «completed» в каждой строке убрано.</p></div>
<div><h3>Сложный → одно место для одной задачи</h3><p>Настройка запуска живёт внутри композера одной строкой, а не тремя чипами над ним и четвёртым внутри. Редкие действия (группа, продолжить сессию) — в одном меню. Поиск по чатам — строка ⌘K в заголовке окна.</p></div>
<div><h3>По-разному на экранах → один скелет</h3><p>Шапка страницы 46px и заголовок на одной линии — на каждой странице. Одна и та же строка списка на десктопе, планшете и телефоне. Три ширины: телефон до 640px, планшет 640–1100px, десктоп.</p></div>
<div><h3>Не современный → тон вместо рамок</h3><p>Поверхности различаются тоном, рамки остались только между колонками. Один сигнальный цвет — там, где нужны вы. Шрифт Inter 13/14px с табличными цифрами.</p></div>
</div></section>

<section><h2>Все элементы и состояния</h2><p class="lead">Каждый фрагмент — в натуральную величину, в выбранной палитре и теме.</p>
${M.specs(pal, th)}</section>

<section><h2>Решения</h2><p class="lead" style="margin-bottom:16px">Ответы сохраняются сами. Когда закончите — нажмите кнопку «Шаг 1 принят» в чате или напишите, что поправить.</p>
<div class="qs"><div>
<fieldset class="q"><legend>1. Палитра</legend>
${opt('palette', 'ink', 'Ink', 'Нейтральные поверхности, белые главные кнопки; карамель — только сигнал «нужны вы» и логотип.', true)}
${opt('palette', 'caramel', 'Caramel', 'Как сейчас: тёплые поверхности, карамель и на кнопках, и на сигналах.')}
${opt('palette', 'iris', 'Iris', 'Холодные нейтральные, фиолетовый акцент, янтарный сигнал.')}
${opt('palette', 'azure', 'Azure', 'Нейтральные, синий акцент, янтарный сигнал.')}
${opt('palette', 'tangerine', 'Tangerine', 'Тёплые поверхности, яркий оранжевый акцент.')}</fieldset>
<fieldset class="q"><legend>2. Порядок в списке чатов</legend>
${opt('list-order', 'stable', 'Порядок ваш, статус — быстрый фильтр', 'Группы и ручной порядок сохраняются, тред сам не переезжает. Сверху фильтры All / Needs you / Working.', true)}
${opt('list-order', 'status', 'Секции по статусу', 'Needs you, Working, Recent — как на шаге 0. Тред переезжает между секциями сам; группы превращаются в цветную точку.')}</fieldset>
<fieldset class="q"><legend>3. Где настройка запуска в новом чате</legend>
${opt('setup-placement', 'inside', 'Внутри композера, одной строкой', 'Агент, проект, папка и ветка, профиль, модель — в нижней строке поля.', true)}
${opt('setup-placement', 'above', 'Чипами над композером', 'Как сейчас.')}</fieldset>
</div><div>
<fieldset class="q"><legend>4. Настройка запуска на телефоне</legend>
${opt('phone-setup', 'sheet', 'Одна строка-сводка и лист снизу', 'Сейчас чипы на телефоне обрезаются до «Ch…» и «Def…».', true)}
${opt('phone-setup', 'chips', 'Чипы в ряд', 'Как сейчас, с горизонтальной прокруткой.')}</fieldset>
<fieldset class="q"><legend>5. Что показывать под композером нового чата</legend>
${opt('start-surface', 'both', 'Fast actions и сохранённые конфигурации', 'Конфигурации сейчас спрятаны под наведением на «+» — так их видно сразу.', true)}
${opt('start-surface', 'fast', 'Только fast actions', 'Конфигурации остаются в меню кнопки нового чата.')}</fieldset>
<fieldset class="q"><legend>6. «По-разному выглядит на разных экранах» — это про что?</legend>
${opt('screens-meaning', 'pages', 'Разные страницы приложения', 'Teams, Tasks, Settings и другие устроены каждая по-своему.')}
${opt('screens-meaning', 'devices', 'Разные устройства и размеры окна', 'Телефон, планшет, узкое и широкое окно.')}
${opt('screens-meaning', 'both', 'И то, и другое', '')}</fieldset>
<fieldset class="q"><legend>7. Что поправить на этом экране</legend>
<textarea data-geniro-answer="notes" aria-label="Комментарии к шагу 1" placeholder="Что не так, чего не хватает, что убрать…"></textarea></fieldset>
</div></div></section>

<section><h2>Как сейчас</h2><p class="lead" style="margin-bottom:16px">Снимки со стенда на свежем main.</p>
<div class="shots3"><figure><img src="${S1}/d-list.png" alt="Текущий десктоп: список чатов и новый чат"><figcaption>Десктоп: 4 строки на чат, 5 иконок в шапке списка, чипы над композером и ещё один внутри</figcaption></figure><figure><img src="${S1}/m-list2.png" alt="Текущий телефон: список чатов"><figcaption>Телефон: 6 иконок в шапке, 8 в нижней панели</figcaption></figure><figure><img src="${S1}/m-list.png" alt="Текущий телефон: новый чат"><figcaption>Телефон: чипы обрезаны до «Ch…», «Def…»</figcaption></figure></div></section>

<section><h2>Дальше</h2><p class="lead">Шаг 2 — Chats: открытый тред. Шапка, транскрипт, статусы, полка над композером, очередь сообщений.</p></section>
</div><script>${M.script1}</script></body></html>`;
M.cssV =
  '\n.n-where{display:flex;justify-content:center;margin:-6px 0 18px}\n.n-wchip{display:inline-flex;align-items:center;gap:7px;height:28px;padding:0 9px 0 11px;border-radius:14px;font-size:12.5px;color:var(--tx);box-shadow:inset 0 0 0 1px var(--line);white-space:nowrap}\n.n-wchip .ic{color:var(--tx2)}\n.n-wchip .in{color:var(--tx3)}\n.pn2{display:flex;padding:0}\n.pn-l{width:216px;padding:4px;border-right:1px solid var(--line);flex:none}\n.pn-r{width:248px;padding:4px;flex:none}\n.rs{width:340px}\n.rs-h{font-size:13px;font-weight:600;padding:8px 10px 6px}\n.ap-start .n-where{justify-content:flex-start;margin:-4px 4px 4px}\n.ap-start .n-wchip{height:34px;border-radius:17px;font-size:14.5px;padding:0 12px 0 14px}\n.ap-who{display:flex;align-items:center;gap:7px;height:34px;padding:0 12px;border-radius:17px;background:var(--bg4);font-size:14px;min-width:0}\n.ap-who .ic{color:var(--tx2)}\n';
M.whoChip = (o = {}) =>
  o.team
    ? `<span class="n-chip ${o.h ? 'h' : ''}"><span class="avs" style="--avs-ring:var(--bg3)">${avx('m')}${avx('k')}${avx('t')}</span>Dev Team ${dn}</span>`
    : `<span class="n-chip ${o.h ? 'h' : ''}">${icx('bot', 's')}claude <span class="sep">·</span> <span class="mut">default model</span> ${dn}</span>`;
M.whereChip = (o = {}) =>
  `<span class="${o.pill ? 'n-wchip' : 'n-chip' + (o.h ? ' h' : '')}">${o.pill ? '<span class="in">in</span>' : ''}<i class="l-gd" style="background:${ATL}"></i>Atlas <span class="sep" style="color:var(--tx3)">·</span> ${icx('git-branch', 's')}main ${dn}</span>`;
M.compV1 = (o = {}) =>
  `<div class="n-comp">${o.text ? '<div class="n-txt">Retries for failed card payments double-charge some customers. Find the cause, fix it and cover it with tests.</div>' : '<div class="n-ph">Message the agent…</div>'}<div class="n-bar">${icx('paperclip', 'mu')}<span style="width:6px"></span>${M.whoChip(o)}<span class="n-send ${o.text ? '' : 'off'}">${icx('arrow-up')}</span></div></div>`;
M.newChatV1 =
  '<div class="n-wrap"><div class="n-col"><div class="n-h">What are we building?</div><div class="n-where"><span class="n-wchip"><span class="in">in</span><i class="l-gd" style="background:#7ba4d8"></i>Atlas <span class="sep" style="color:var(--tx3)">·</span> <i data-lucide="git-branch" class="ic s"></i>main <i data-lucide="chevron-down" class="ic xs fa"></i></span></div><div class="n-comp"><div class="n-txt">Retries for failed card payments double-charge some customers. Find the cause, fix it and cover it with tests.</div><div class="n-bar"><i data-lucide="paperclip" class="ic mu"></i><span style="width:6px"></span><span class="n-chip "><i data-lucide="bot" class="ic s"></i>claude <span class="sep">·</span> <span class="mut">default model</span> <i data-lucide="chevron-down" class="ic xs fa"></i></span><span class="n-send "><i data-lucide="arrow-up" class="ic "></i></span></div></div><div class="n-fa"><span class="n-fchip"><i data-lucide="zap" class="ic xs"></i>Review the pull request</span><span class="n-fchip"><i data-lucide="zap" class="ic xs"></i>Write tests for the change</span><span class="n-fchip"><i data-lucide="zap" class="ic xs"></i>Explain this module</span><span class="n-fchip"><i data-lucide="pencil" class="ic xs"></i>Edit</span></div><div class="n-cfg-h"><span class="grow">Saved configurations</span><span>All configurations</span></div><div class="n-cfgs"><div class="n-cfg"><div class="t"><i class="l-gd" style="background:#7ba4d8"></i><span class="tr">Atlas · main</span></div><div class="s tr">Dev Team · atlas-web</div></div><div class="n-cfg"><div class="t"><i class="l-gd" style="background:#7ba4d8"></i><span class="tr">Atlas · release</span></div><div class="s tr">claude · atlas-web · release/4.12</div></div><div class="n-cfg"><div class="t"><i class="l-gd" style="background:#b294d3"></i><span class="tr">Geniro app · main</span></div><div class="s tr">codex · geniro-app</div></div></div></div></div>';
M.deskV1 = (pal, th) =>
  `<div class="mk desk" data-dir="a" data-pal="${pal}" data-th="${th}" role="img" aria-label="Вариант 1 на десктопе: где запускать — под заголовком, кто — в поле">${M.titleBar}<div class="a-body">${M.rail}${M.list('stable')}<div class="a-main"><div class="a-mh"><span class="t">New chat</span></div>${M.newChatV1}</div></div></div>`;
M.whoPanel =
  '<div class="mn pn2"><div class="pn-l"><div class="mn-in" style="margin:-4px -4px 4px"><i data-lucide="search" class="ic s"></i>Search agents, teams…</div><div class="mn-l">Agents</div><div class="mn-i on"><i data-lucide="bot" class="ic s"></i><span class="tr">claude</span><span class="r"><i data-lucide="check" class="ic s"></i></span></div><div class="mn-i "><i data-lucide="square-terminal" class="ic s"></i><span class="tr">cursor</span><span class="r"><span style="color:var(--warn)">Sign in</span></span></div><div class="mn-i dis"><i data-lucide="code" class="ic s"></i><span class="tr">codex</span><span class="r">Not installed</span></div><div class="mn-l">Teams</div><div class="mn-i "><i data-lucide="users-round" class="ic s"></i><span class="tr">Dev Team</span><span class="r">4</span></div><div class="mn-i "><i data-lucide="users-round" class="ic s"></i><span class="tr">Figures team</span><span class="r">2</span></div></div><div class="pn-r"><div class="mn-l">claude</div><div class="mn-i "><i data-lucide="sparkles" class="ic s"></i><span class="tr">Model</span><span class="r">default <i data-lucide="chevron-right" class="ic xs"></i></span></div><div class="mn-i "><i data-lucide="gauge" class="ic s"></i><span class="tr">Effort</span><span class="r">default <i data-lucide="chevron-right" class="ic xs"></i></span></div><div class="mn-i "><i data-lucide="shield-check" class="ic s"></i><span class="tr">Approval</span><span class="r">ask <i data-lucide="chevron-right" class="ic xs"></i></span></div><div class="mn-i "><i data-lucide="id-card" class="ic s"></i><span class="tr">Profile</span><span class="r">Work <i data-lucide="chevron-right" class="ic xs"></i></span></div><div class="mn-sep"></div><div class="mn-i "><i data-lucide="sliders-horizontal" class="ic s"></i><span class="tr">More settings</span><span class="r"><i data-lucide="chevron-right" class="ic xs"></i></span></div></div></div>';
M.wherePanel =
  '<div class="mn-two"><div class="mn" style="width:250px"><div class="mn-i "><i data-lucide="folder-git-2" class="ic s"></i><span class="tr">Project</span><span class="r"><i class="l-gd" style="background:#7ba4d8"></i>Atlas <i data-lucide="chevron-right" class="ic xs"></i></span></div><div class="mn-i on"><i data-lucide="folder" class="ic s"></i><span class="tr">Folder</span><span class="r">atlas-web <i data-lucide="chevron-right" class="ic xs"></i></span></div><div class="mn-i "><i data-lucide="git-branch" class="ic s"></i><span class="tr">Branch</span><span class="r">main <i data-lucide="chevron-right" class="ic xs"></i></span></div></div><div class="mn" style="width:270px"><div class="mn-l">Recents</div><div class="mn-i on"><i data-lucide="folder" class="ic s"></i><span class="tr">~/code/atlas-web</span><span class="r"><i data-lucide="check" class="ic s"></i></span></div><div class="mn-i "><i data-lucide="folder" class="ic s"></i><span class="tr">~/code/geniro-app</span></div><div class="mn-i "><i data-lucide="folder" class="ic s"></i><span class="tr">~/code/price-crawler</span></div><div class="mn-sep"></div><div class="mn-i "><i data-lucide="folder-open" class="ic s"></i><span class="tr">Choose folder…</span></div></div></div>';
M.setupPanel =
  '<div class="mn rs"><div class="rs-h">Run setup</div><div class="mn-i "><i data-lucide="bot" class="ic s"></i><span class="tr">Agent or team</span><span class="r">claude <i data-lucide="chevron-right" class="ic xs"></i></span></div><div class="mn-i "><i data-lucide="folder-git-2" class="ic s"></i><span class="tr">Project</span><span class="r">Atlas <i data-lucide="chevron-right" class="ic xs"></i></span></div><div class="mn-i "><i data-lucide="folder" class="ic s"></i><span class="tr">Folder</span><span class="r">atlas-web <i data-lucide="chevron-right" class="ic xs"></i></span></div><div class="mn-i "><i data-lucide="git-branch" class="ic s"></i><span class="tr">Branch</span><span class="r">main <i data-lucide="chevron-right" class="ic xs"></i></span></div><div class="mn-i "><i data-lucide="id-card" class="ic s"></i><span class="tr">Profile</span><span class="r">Work <i data-lucide="chevron-right" class="ic xs"></i></span></div><div class="mn-i "><i data-lucide="sparkles" class="ic s"></i><span class="tr">Model</span><span class="r">default <i data-lucide="chevron-right" class="ic xs"></i></span></div><div class="mn-i "><i data-lucide="shield-check" class="ic s"></i><span class="tr">Approval</span><span class="r">ask <i data-lucide="chevron-right" class="ic xs"></i></span></div><div class="mn-i "><i data-lucide="gauge" class="ic s"></i><span class="tr">Effort</span><span class="r">default <i data-lucide="chevron-right" class="ic xs"></i></span></div><div class="mn-i "><i data-lucide="minimize-2" class="ic s"></i><span class="tr">Auto-compact</span><span class="r">off <i data-lucide="chevron-right" class="ic xs"></i></span></div></div>';
M.phoneV1 = (
  pal,
  th,
) => `<div class="mk phone" data-dir="a" data-pal="${pal}" data-th="${th}" role="img" aria-label="Вариант 1 на телефоне">${M.statusBar}<div class="ap-nh"><span class="ap-ib">${icx('chevron-left', 'l')}</span><span class="t grow">New chat</span></div>
<div class="ap-start"><div class="n-h">What are we building?</div><div class="n-where">${M.whereChip({ pill: true })}</div>
<div class="lab">Fast actions</div><div class="n-fa"><span class="n-fchip">${icx('zap', 'xs')}Review the pull request</span><span class="n-fchip">${icx('zap', 'xs')}Write tests</span><span class="n-fchip">${icx('zap', 'xs')}Explain this module</span></div>
<div class="lab">Saved configurations</div>${M.cfgs(3)}</div>
<div class="ap-dock"><div class="n-ph">Message the agent…</div><div class="ap-sum">${icx('paperclip', 'l mu')}<span class="ap-who">${icx('bot', 's')}<span class="tr">claude · default model</span>${dn}</span><span class="grow"></span><span class="n-send off">${icx('arrow-up')}</span></div></div>${M.homeBar}</div>`;
M.pageV = (
  pal = 'ink',
  th = 'dark',
) => `<!doctype html><html lang="ru"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>Новый чат — настройка запуска</title>
<link href="https://fonts.googleapis.com/css2?family=Inter:wght@400;500;600;700&family=JetBrains+Mono:wght@400;500&display=swap" rel="stylesheet">
<script src="https://cdn.jsdelivr.net/npm/lucide@1.52.0/dist/umd/lucide.min.js"></script>
<style>${M.cssPage1}${M.cssBase}${M.cssALayout}${M.cssPal}${M.css1}${M.cssV}
.vrow{display:grid;grid-template-columns:minmax(0,1fr) minmax(0,300px);gap:28px;align-items:start;margin-top:16px}
@container (max-width:900px){.vrow{grid-template-columns:minmax(0,1fr)}.vrow>figure:last-child{max-width:390px}}
.pros{margin:10px 0 0;padding-left:18px;color:var(--pg-mu);font-size:14px;max-width:78ch}
.pros li{margin:3px 0}
.pros b{color:var(--pg-fg);font-weight:600}
</style></head><body><div class="pg">
<div class="eyebrow">Редизайн Geniro · шаг 1, уточнение</div>
<h1>Новый чат: вместо длинной строки чипов</h1>
<p class="lead">На шаге 1 в нижней строке поля стояло шесть элементов подряд. Ниже три способа собрать их по смыслу — «кто работает» и «где работает». Палитра и тема переключаются, как раньше.</p>
<div class="bar"><div class="seg" role="group" aria-label="Палитра">${[
  ['ink', 'Ink', '#e0aa68'],
  ['caramel', 'Caramel', '#dda765'],
  ['iris', 'Iris', '#a09ef7'],
  ['azure', 'Azure', '#6eaaff'],
  ['tangerine', 'Tangerine', '#ff9457'],
]
  .map(
    ([k, l, c]) =>
      `<button type="button" data-setpal="${k}" aria-pressed="${k === pal}"><i class="sw" style="background:${c}"></i>${l}</button>`,
  )
  .join('')}</div>
<div class="seg" role="group" aria-label="Тема макета"><button type="button" data-setth="dark" aria-pressed="true">Тёмная</button><button type="button" data-setth="light" aria-pressed="false">Светлая</button></div></div>

<h3 class="sph" style="margin-top:8px">Было на шаге 1 — шесть элементов в одной строке</h3>
<div class="spx">${spec(720, 'Скрепка, агент, проект, папка с веткой, профиль, модель — все одного веса.', `<div class="n-comp"><div class="n-ph">Message the agent…</div><div class="n-bar">${M.chips()}<span class="n-send off">${icx('arrow-up')}</span></div></div>`, pal, th)}</div>

<section><h2>Вариант 1 — «где» под заголовком, «кто» в поле</h2>
<p class="lead">В поле остаётся один чип: агент и его модель. Где запускать — одна тихая строка под заголовком. Тот же единственный чип потом живёт в поле открытого треда.</p>
<div class="vrow">${figx(1280, 800, M.deskV1(pal, th), 'Десктоп: экран нового чата целиком')}${figx(390, 844, M.phoneV1(pal, th), 'Телефон: те же два элемента, без листа-сводки')}</div>
<div class="spx" style="margin-top:22px">${spec(504, 'Чип «кто»: слева выбираем агента или команду, справа — его модель, effort, approval и профиль.', M.whoPanel, pal, th)}${spec(566, 'Строка «где»: проект, папка и ветка — три строки со значениями, выбор во втором уровне.', M.wherePanel, pal, th)}${spec(720, 'Цель — команда: модель и профиль задаёт команда, поэтому чип короче.', `<div class="n-comp"><div class="n-ph">Message the team…</div><div class="n-bar">${icx('paperclip', 'mu')}<span style="width:6px"></span>${M.whoChip({ team: true })}<span class="n-chip mut" style="margin-left:auto">first to ${avx('m')} Mira</span><span class="n-send off" style="margin-left:4px">${icx('arrow-up')}</span></div></div>`, pal, th)}</div>
<ul class="pros"><li><b>Видно сразу:</b> кто работает, на какой модели, в каком проекте и на какой ветке.</li><li><b>До любого значения</b> — два нажатия; настройки агента собраны в одном окне вместо трёх отдельных меню.</li><li><b>Цена:</b> папка видна только как проект; если проекта нет, в строке стоит имя папки.</li></ul></section>

<section><h2>Вариант 2 — две группы внутри поля</h2>
<p class="lead">Всё остаётся в одном объекте: «кто» слева, «где» справа у кнопки отправки. Меню те же, что в варианте 1.</p>
<div class="spx" style="margin-top:16px">${spec(720, 'Два чипа по краям вместо шести подряд.', `<div class="n-comp"><div class="n-ph">Message the agent…</div><div class="n-bar">${icx('paperclip', 'mu')}<span style="width:6px"></span>${M.whoChip()}<span class="grow"></span>${M.whereChip()}<span class="n-send off" style="margin-left:4px">${icx('arrow-up')}</span></div></div>`, pal, th)}</div>
<ul class="pros"><li><b>Видно сразу:</b> то же, что в варианте 1.</li><li><b>Плюс:</b> экран нового чата не меняется — только строка поля.</li><li><b>Цена:</b> в открытом треде чип «где» не нужен, и поле там будет выглядеть иначе, чем здесь.</li></ul></section>

<section><h2>Вариант 3 — одна сводка</h2>
<p class="lead">В поле один чип со сводкой; все настройки — в одном окне списком.</p>
<div class="spx" style="margin-top:16px">${spec(720, 'Один чип вместо шести.', `<div class="n-comp"><div class="n-ph">Message the agent…</div><div class="n-bar">${icx('paperclip', 'mu')}<span style="width:6px"></span><span class="n-chip">${icx('bot', 's')}claude <span class="sep">·</span> Atlas <span class="sep">·</span> main ${dn}</span><span class="n-send off">${icx('arrow-up')}</span></div></div>`, pal, th)}${spec(380, 'Окно «Run setup»: девять строк.', M.setupPanel, pal, th)}</div>
<ul class="pros"><li><b>Плюс:</b> самое чистое поле; на телефоне и десктопе одно и то же окно.</li><li><b>Цена:</b> модель не видна, пока не откроешь окно; смена любой настройки — два-три нажатия через список из девяти строк.</li></ul></section>

<section><h2>Решение</h2>
<fieldset class="q" style="margin-top:12px"><legend>Как собрать настройку запуска в новом чате?</legend>
${optx('composer-setup', 'where-above', 'Вариант 1 — «где» под заголовком, «кто» в поле', 'Один чип в поле, такой же в открытом треде.', true)}
${optx('composer-setup', 'two-groups', 'Вариант 2 — две группы внутри поля', '«Кто» слева, «где» справа.')}
${optx('composer-setup', 'summary', 'Вариант 3 — одна сводка и окно', 'Минимум в поле, всё остальное за одним нажатием.')}
${optx('composer-setup', 'row', 'Оставить строку из шага 1', 'Шесть элементов подряд.')}</fieldset>
<fieldset class="q"><legend>Что ещё поправить</legend><textarea data-geniro-answer="composer-notes" aria-label="Комментарии к настройке запуска" placeholder="Например: что обязательно должно быть видно без нажатия…"></textarea></fieldset></section>
</div><script>${M.script1}</script></body></html>`;
M.css2 =
  '\n.t-pill{display:inline-flex;align-items:center;gap:6px;height:22px;padding:0 9px;border-radius:11px;font-size:12px;font-weight:500;white-space:nowrap;flex:none;background:var(--bg4);color:var(--tx)}\n.t-pill.att{background:var(--att-soft);color:var(--att)}\n.t-pill.bad{background:var(--bad-soft);color:var(--bad)}\n.t-pill.pl{background:transparent;color:var(--tx2);padding:0;font-weight:400}\n.t-pill.pl .ic{color:var(--ok)}\n.t-where{display:inline-flex;align-items:center;gap:6px;font-size:12px;color:var(--tx2);white-space:nowrap;flex:none}\n.t-where .ic{color:var(--tx3)}\n.t-read{font-size:12px;color:var(--tx2);white-space:nowrap;flex:none}\n.t-sep{width:1px;height:16px;background:var(--line);flex:none;margin:0 2px}\n.a-ib.cnt{width:auto;padding:0 7px;gap:5px;display:inline-flex;align-items:center;font-size:12px;color:var(--tx2)}\n.mk .avs .av.live{box-shadow:0 0 0 2px var(--bg2),0 0 0 3.5px var(--run)}\n.mk .avs .av.live+.av{margin-left:-3px}\n.t-div{display:flex;align-items:center;gap:10px;color:var(--tx3);font-size:11.5px;white-space:nowrap}\n.t-div::before,.t-div::after{content:"";height:1px;background:var(--line);flex:1}\n.t-end{display:flex;align-items:center;gap:7px;color:var(--tx3);font-size:12px}\n.t-end .ic{color:var(--ok)}.t-end.stop .ic{color:var(--tx3)}.t-end.fail .ic{color:var(--bad)}\n.t-thk{font-size:13px;line-height:1.55;color:var(--tx2);font-style:italic;border-left:2px solid var(--line);padding-left:12px}\n.t-tl{display:flex;flex-direction:column;gap:1px;margin:2px 0 0 21px;border-left:1px solid var(--line);padding-left:10px}\n.t-tr{display:flex;align-items:center;gap:8px;min-height:26px;font-size:12.5px;color:var(--tx2);min-width:0}\n.t-tr .ic{color:var(--tx3)}\n.t-tr .p{font-family:var(--mono);font-size:12px;color:var(--tx)}\n.t-tr .r{margin-left:auto;padding-left:10px;font-size:11.5px;color:var(--tx3);white-space:nowrap;display:flex;align-items:center;gap:5px}\n.t-out{font:400 12px/1.5 var(--mono);background:var(--bg0);border-radius:8px;padding:9px 12px;color:var(--tx2);margin:2px 0 4px;white-space:pre;overflow:hidden}\n.mk .a-prose code,.mk .a-bub code{font:400 12.5px var(--mono);background:var(--bg4);border-radius:4px;padding:1px 5px}\n.mk .a-prose ul{padding-left:20px;margin:6px 0}\n.mk .a-prose li{margin:2px 0}\n.mk .a-prose a{color:var(--tx);text-decoration:underline;text-decoration-color:var(--tx3);text-underline-offset:3px}\n.t-code{background:var(--bg0);border-radius:8px;margin:8px 0 2px;overflow:hidden}\n.t-code .h{display:flex;align-items:center;height:28px;padding:0 10px 0 12px;font-size:11.5px;color:var(--tx3);border-bottom:1px solid var(--line)}\n.t-code pre{font:400 12px/1.55 var(--mono);padding:9px 12px;color:var(--tx);white-space:pre;overflow:hidden}\n.t-code .k{color:var(--att)}.t-code .s{color:var(--ok)}.t-code .c{color:var(--tx3)}\n.t-att{display:flex;gap:6px;margin-bottom:8px}\n.t-att .n-thumb{width:44px;height:44px}\n.t-ns{display:flex;align-items:center;gap:7px;font-size:12px;color:var(--bad);margin-top:1px}\n.t-ns .lnk{color:var(--tx);text-decoration:underline;text-underline-offset:3px;text-decoration-color:var(--tx3)}\n.a-bub.ns{background:transparent;box-shadow:inset 0 0 0 1px var(--line);color:var(--tx2)}\n.t-err{background:var(--bad-soft);border-radius:10px;padding:10px 12px;font-size:13px}\n.t-err .h{display:flex;align-items:center;gap:8px;color:var(--bad);font-weight:500}\n.t-err .d{color:var(--tx2);margin:3px 0 9px 24px;font-size:12.5px}\n.t-btn{display:inline-flex;align-items:center;gap:6px;height:26px;padding:0 10px;border-radius:7px;background:var(--bg3);box-shadow:0 0 0 1px var(--line);font-size:12.5px;color:var(--tx);white-space:nowrap}\n.t-jump{display:inline-flex;align-items:center;gap:6px;height:28px;padding:0 12px 0 9px;border-radius:14px;background:var(--bg3);box-shadow:0 0 0 1px var(--line),0 6px 18px rgba(0,0,0,.28);font-size:12px;color:var(--tx)}\n.q-strip{background:var(--bg3);border-radius:10px;margin-bottom:8px;overflow:hidden;box-shadow:0 0 0 1px var(--line)}\n.q-r{display:flex;align-items:center;gap:8px;min-height:34px;padding:0 6px 0 8px;font-size:13px;min-width:0}\n.q-r+.q-r{border-top:1px solid var(--line)}\n.q-r .grip{color:var(--tx3)}\n.q-r .st{font-size:11.5px;color:var(--tx3);white-space:nowrap}\n.q-r .st.w{color:var(--warn)}\n.q-btn{height:24px;padding:0 8px;border-radius:6px;font-size:12px;color:var(--tx);background:var(--bg4);white-space:nowrap;display:inline-flex;align-items:center;flex:none}\n.q-ib{width:24px;height:24px;display:grid;place-items:center;color:var(--tx2);flex:none}\n.c-q{height:30px;border-radius:9px;background:var(--ac);color:var(--ac-ink);padding:0 5px 0 11px;display:inline-flex;align-items:center;gap:5px;font-size:12.5px;font-weight:600;flex:none;white-space:nowrap}\n.c-stop{width:30px;height:30px;border-radius:9px;background:var(--bad-soft);color:var(--bad);display:grid;place-items:center;flex:none}\n.c-stop .ic{fill:currentColor}\n.c-ctx{display:inline-flex;align-items:center;gap:6px;font-size:12px;color:var(--tx3);white-space:nowrap;padding:0 6px;height:28px}\n.c-ctx.hot{color:var(--warn)}\n.mk .ring.hot{background:conic-gradient(var(--warn) calc(var(--p)*1%),var(--bg4) 0)}\n.c-hint{font-size:12px;color:var(--tx3);margin-top:6px;display:flex;align-items:center;gap:6px}\n.c-drop{border:1.5px dashed var(--tx3);border-radius:14px;min-height:92px;display:grid;place-items:center;color:var(--tx2);font-size:13px;background:var(--bg3)}\n.c-arch{display:flex;align-items:center;gap:10px;background:var(--bg3);border-radius:12px;padding:12px 14px;font-size:13px;color:var(--tx2);box-shadow:0 0 0 1px var(--line)}\n.sh-act{display:inline-flex;align-items:center;gap:6px;height:24px;padding:0 10px;border-radius:6px;box-shadow:inset 0 0 0 1px var(--line);font-size:12px;color:var(--tx);white-space:nowrap}\n.sh-act .ic{color:var(--tx2)}\n.sh-wait{display:flex;align-items:center;gap:8px;height:30px;padding:0 10px;border-radius:8px;background:var(--bg3);font-size:12.5px;color:var(--tx2);margin-bottom:8px}\n.pr-dot{width:8px;height:8px;border-radius:50%;flex:none;display:block}\n.hrow{display:flex;gap:12px;align-items:center}\n.hrow+.hrow{margin-top:8px}\n.hrow .sp-lbl{padding-top:0;width:104px}\n.hbar{background:var(--bg2);border-radius:9px;flex:1;min-width:0;box-shadow:0 0 0 1px var(--line)}\n.hbar .a-mh{border-bottom:0;height:44px;padding:0 10px 0 16px}\n.sp-col{background:var(--bg2);padding:18px 20px}\n.sp-col>*+*{margin-top:12px}\n.sp-cap{font-size:11.5px;color:var(--tx3);margin-bottom:-6px}\n.mk.tab .a-scroll{padding:18px 24px 0}.mk.tab .a-col{width:100%;max-width:720px}.mk.tab .a-dock{padding:10px 24px 16px}.mk.tab .a-dock>div{width:100%;max-width:720px}\n.ap-q{flex:none;margin:0 12px 6px;background:var(--bg3);border-radius:14px;box-shadow:0 0 0 1px var(--line);display:flex;align-items:center;gap:8px;padding:0 6px 0 12px;min-height:38px;font-size:14px}\n.ap-q .st{font-size:12px;color:var(--tx3);white-space:nowrap}\n.ap-comp2{flex:none;margin:0 10px 6px;background:var(--bg3);border-radius:20px;box-shadow:0 0 0 1px var(--line);padding:10px 8px 8px 14px}\n.ap-comp2 .n-ph{font-size:16px;min-height:26px}\n.ap-comp2 .c-stop{width:34px;height:34px;border-radius:17px}\n\n.ap-body>*{flex:none}\n\n.sp-col .a-shelf,.sp-col .sh-wait{margin-bottom:0}\n.sp-col .sp-cap{margin-bottom:-4px;margin-top:16px}\n.sp-col .sp-cap:first-child{margin-top:0}\n\n.t-pill.pl.ar .ic{color:var(--tx3)}\n';
M.T2 = {
  'user':
    'Retries for failed card payments double-charge some customers. Find the cause, fix it and cover it with tests.',
  'prose':
    'The duplicate charge comes from the retry worker minting a new idempotency key on every attempt. Kenji fixes the key derivation in <code>retry-worker.ts</code>, Tess writes the regression test.',
  'calls': [
    {
      'to': 'k',
      'who': 'Kenji · Senior Engineer',
      't': 'Fix the idempotency key in the retry worker',
      'cli': 'claude',
      'state': 'ok',
      'time': '6m',
      'note': 'key now derives from order id + attempt group; 3 files changed',
    },
    {
      'to': 't',
      'who': 'Tess · QA',
      't': 'Regression test for the double charge',
      'cli': 'cursor · 1/3',
      'state': 'run',
      'time': '48s',
      'note': 'running the payment suite…',
    },
  ],
};
M.call2 = (c, phone) =>
  phone
    ? `<div class="a-call"><div class="a-call-av">${av2(c.to)}</div><div class="grow"><div class="a-ct">${c.t}</div><div class="a-cs"><span class="tr">${c.who.split(' · ')[0]} · ${c.cli}</span><span class="grow"></span>${c.state === 'ok' ? `<span class="ok row nw" style="gap:4px">${ic2('check', 'xs')}${c.time}</span>` : `<span class="row nw" style="gap:5px"><span class="spin"></span>${c.time}</span>`}</div></div></div>`
    : `<div class="a-call"><div class="a-call-av">${av2('m')}${ic2('arrow-right', 'xs')}${av2(c.to)}</div><div class="grow"><div class="a-ct tr">${c.t}</div><div class="a-cs tr">${c.who} — ${c.note}</div></div><span class="a-chip">${c.cli}</span><span class="a-state ${c.state === 'ok' ? 'ok' : ''} num">${c.state === 'ok' ? ic2('check', 's') : '<span class="spin"></span>'}${c.time}</span></div>`;
M.whoThread = (o = {}) =>
  `<span class="n-chip">${av2('m')}Mira <span class="sep">·</span> <span class="mut">fable</span> ${dn2}</span>`;
M.ctx = (p = 16, txt = '156k / 1M', hot = false) =>
  `<span class="c-ctx ${hot ? 'hot' : ''}"><span class="ring ${hot ? 'hot' : ''}" style="--p:${p}"></span><span class="num">${txt}</span></span>`;
M.shelf2 = (phone) =>
  phone
    ? `<div class="ap-shelf"><span class="a-pill">${ic2('git-pull-request', 's')}#482 <span class="ok">open</span></span><span class="a-pill num">${ic2('file-diff', 's')}+124 −18</span><span class="a-pill num">${ic2('list-checks', 's')}2/6</span><span class="a-pill num">${ic2('flag', 's')}Build 3/7</span><span class="a-pill num">${ic2('target', 's')}5/8</span></div>`
    : `<div class="a-shelf"><span class="a-pill">${ic2('git-pull-request', 's')}#482 <span class="ok">open</span></span><span class="a-pill num">${ic2('file-diff', 's')}+124 <span class="fa">−18</span></span><span class="sh-act">${ic2('mouse-pointer-click', 's')}PR merged</span><span class="grow"></span><span class="a-stat num">${ic2('list-checks', 's')}Tasks 2/6</span><span class="a-stat num">${ic2('flag', 's')}Build 3/7</span><span class="a-stat num">${ic2('target', 's')}Goals 5/8</span><span class="a-stat num">${ic2('notebook-pen', 's')}Notes 12</span></div>`;
M.queue1 =
  '<div class="q-strip"><div class="q-r"><i data-lucide="grip-vertical" class="ic s grip"></i><span class="tr grow">Also check that refunds are not retried twice.</span><span class="st">sends when Mira’s turn ends</span><span class="q-btn">Send now</span><span class="q-ib"><i data-lucide="pencil" class="ic s"></i></span><span class="q-ib"><i data-lucide="x" class="ic s"></i></span></div></div>';
M.compWorking =
  '<div class="a-comp"><div class="a-ph">Working — your message will queue…</div><div class="row" style="gap:2px;margin-left:-6px"><i data-lucide="paperclip" class="ic mu"></i><span style="width:6px"></span><span class="n-chip"><span class="av m ">M</span>Mira <span class="sep">·</span> <span class="mut">fable</span> <i data-lucide="chevron-down" class="ic xs fa"></i></span><span class="c-ctx "><span class="ring " style="--p:16"></span><span class="num">156k / 1M</span></span><span class="grow"></span><span class="c-stop"><i data-lucide="square" class="ic xs"></i></span></div></div>';
M.flow2 = (phone) =>
  phone
    ? flowSrc(true)
        .replace(/<div class="t-end">[\s\S]*?<\/div>\n/, '')
        .replace(/<div class="t-att">[\s\S]*?<\/div><\/div>/, '')
    : flowSrc(false);
M.hdRight =
  '<span class="t-where"><i class="l-gd" style="background:#7ba4d8"></i>Atlas <span class="fa">·</span> <i data-lucide="git-branch" class="ic s"></i>main</span><span class="t-sep"></span><span class="t-read num">2h 14m · ≈ $18.40</span><span class="avs" style="margin:0 6px 0 8px"><span class="av m live">M</span><span class="av t live">T</span><span class="av k ">K</span></span><span class="a-ib cnt"><i data-lucide="file-diff" class="ic "></i><span class="num">3</span></span><span class="a-ib"><i data-lucide="globe" class="ic "></i></span><span class="a-ib"><i data-lucide="terminal" class="ic "></i></span><span class="a-ib"><i data-lucide="panel-right" class="ic "></i></span><span class="a-ib"><i data-lucide="ellipsis" class="ic "></i></span>';
M.list2 = (v) => {
  M.R.r1.on = true;
  const h = M.list(v);
  M.R.r1.on = false;
  return h;
};
M.desk2 = (
  pal,
  th,
) => `<div class="mk desk" data-dir="a" data-pal="${pal}" data-th="${th}" role="img" aria-label="Десктоп: открытый тред команды, идёт работа">${M.titleBar}<div class="a-body">${M.rail}${M.list2('stable')}${M.list2('status')}<div class="a-main">
<div class="a-mh"><span class="t tr">Checkout: retry failed payments</span><span class="t-pill"><span class="spin"></span>Running</span><span class="grow"></span>${M.hdRight}</div>
<div class="a-scroll"><div class="a-col">${M.flow2(false)}</div></div>
<div class="a-dock"><div>${M.shelf2(false)}${M.queue1}${M.compWorking}</div></div>
</div></div></div>`;
M.tab2 = (
  pal,
  th,
) => `<div class="mk tab" data-dir="a" data-pal="${pal}" data-th="${th}" role="img" aria-label="Планшет: открытый тред, список свёрнут"><div class="tab-sb"><span>9:41</span><span class="row" style="gap:5px">${ic2('wifi', 's')}${ic2('battery-full')}</span></div><div class="a-body">${M.rail}<div class="a-main" style="border-radius:12px 0 0 0">
<div class="a-mh" style="padding-left:10px"><span class="a-ib">${ic2('panel-left')}</span><span class="t tr">Checkout: retry failed payments</span><span class="t-pill"><span class="spin"></span>Running</span><span class="grow"></span><span class="t-read num">2h 14m · ≈ $18.40</span><span class="avs" style="margin:0 6px 0 8px">${av2('m', 'live')}${av2('t', 'live')}${av2('k')}</span><span class="a-ib">${ic2('panel-right')}</span><span class="a-ib">${ic2('ellipsis')}</span></div>
<div class="a-scroll"><div class="a-col">
<div class="t-div">Today</div>
<div class="a-user"><div class="a-bub">Before touching code, give me the plan.</div><div class="a-meta num">14:58</div></div>
<div class="a-prose"><div class="a-who">${av2('m')}<b>Mira</b><span>Manager</span></div>Plan for the fix:<ul><li>derive the key from the order id and the attempt group;</li><li>add a regression test that replays a timed-out charge;</li><li>review the <code>payment_attempts</code> migration before merging.</li></ul></div>
${M.flow2(false)}
</div></div>
<div class="a-dock"><div>${M.shelf2(false)}${M.queue1}${M.compWorking}</div></div>
</div></div></div>`;
M.phone2 = (
  pal,
  th,
) => `<div class="mk phone" data-dir="a" data-pal="${pal}" data-th="${th}" role="img" aria-label="Телефон: открытый тред, идёт работа">${M.statusBar}
<div class="ap-th"><span class="ap-ib">${ic2('chevron-left', 'l')}</span><div class="grow"><div class="t tr">Checkout: retry failed payments</div><div class="s"><span class="spin"></span><span class="tr num">Running · 2h 14m · ≈ $18.40</span></div></div><span class="avs">${av2('m', 'live')}${av2('t', 'live')}</span><span class="ap-ib">${ic2('ellipsis', 'l')}</span></div>
<div class="ap-body">${M.flow2(true)}</div>
${M.shelf2(true)}
<div class="ap-q"><span class="tr grow">Also check that refunds are not…</span><span class="st">queued</span><span class="q-ib">${ic2('x', 's')}</span></div>
<div class="ap-comp2"><div class="n-ph">Message queues while working…</div><div class="row" style="gap:6px">${ic2('paperclip', 'l mu')}<span class="ap-who">${av2('m')}<span class="tr">Mira · fable</span>${dn2}</span><span class="ring" style="--p:16"></span><span class="grow"></span><span class="c-stop">${ic2('square', 'xs')}</span></div></div>
${M.homeBar}</div>`;
M.specs2 = (pal, th) =>
  specs2b(pal, th).replace(
    '<span class="t-pill pl" style="color:var(--tx3)">',
    '<span class="t-pill pl ar" style="color:var(--tx3)">',
  );
M.phoneActions = (
  pal,
  th,
) => `<div class="mk phone" data-dir="a" data-pal="${pal}" data-th="${th}" role="img" aria-label="Телефон: действия треда в листе">${M.statusBar}
<div class="ap-th"><span class="ap-ib">${ic2('chevron-left', 'l')}</span><div class="grow"><div class="t tr">Checkout: retry failed payments</div><div class="s"><span class="spin"></span><span class="tr num">Running · 2h 14m · ≈ $18.40</span></div></div></div>
<div class="ap-body">${M.flow2(true)}</div>
<div class="ap-dim"></div><div class="ap-sheet"><i class="ap-grab"></i>
${[
  ['users-round', 'Agents', '2 working'],
  ['file-diff', 'Changes', '3 files'],
  ['globe', 'Browser', ''],
  ['terminal', 'Terminal', ''],
  ['search', 'Search this conversation', ''],
  ['history', 'Timeline', ''],
  ['chart-gantt', 'Where the run went', ''],
  ['notebook-pen', 'Thread notes', '12'],
  ['scan-search', 'Analyze thread…', ''],
  ['archive', 'Archive', ''],
]
  .map(
    ([i, l, v]) =>
      `<div class="ap-sr">${ic2(i)}<span>${l}</span><span class="v"><span class="tr">${v}</span>${ic2('chevron-right', 's')}</span></div>`,
  )
  .join('')}
${M.homeBar}</div></div>`;
M.page2 = (
  pal = 'ink',
  th = 'dark',
) => `<!doctype html><html lang="ru"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>Редизайн Geniro — шаг 2</title>
<link href="https://fonts.googleapis.com/css2?family=Inter:wght@400;500;600;700&family=JetBrains+Mono:wght@400;500&display=swap" rel="stylesheet">
<script src="https://cdn.jsdelivr.net/npm/lucide@1.52.0/dist/umd/lucide.min.js"></script>
<style>${M.cssPage1}${M.cssBase}${M.cssALayout}${M.cssPal}${M.css1}${M.cssV}${M.css2}
.debt{border:1px solid var(--pg-bd);border-radius:12px;padding:18px 20px 4px;margin-top:22px}
.debt h2{font-size:16px;margin-bottom:4px}
</style></head><body><div class="pg">
<div class="eyebrow">Редизайн Geniro · шаг 2 из 13</div>
<h1>Chats: открытый тред</h1>
<p class="lead">Шапка, транскрипт, статусы, полка, поле ввода и очередь — на десктопе, планшете и телефоне, затем каждое состояние отдельно. Палитра, тема и вид списка переключаются для всех макетов сразу.</p>
<div class="bar"><div class="seg" role="group" aria-label="Палитра">${[
  ['ink', 'Ink', '#e0aa68'],
  ['caramel', 'Caramel', '#dda765'],
  ['iris', 'Iris', '#a09ef7'],
  ['azure', 'Azure', '#6eaaff'],
  ['tangerine', 'Tangerine', '#ff9457'],
]
  .map(
    ([k, l, c]) =>
      `<button type="button" data-setpal="${k}" aria-pressed="${k === pal}"><i class="sw" style="background:${c}"></i>${l}</button>`,
  )
  .join('')}</div>
<div class="seg" role="group" aria-label="Тема макета"><button type="button" data-setth="dark" aria-pressed="true">Тёмная</button><button type="button" data-setth="light" aria-pressed="false">Светлая</button></div>
<div class="seg" role="group" aria-label="Вид списка"><button type="button" data-setlist="stable" aria-pressed="true">Порядок ваш + фильтры</button><button type="button" data-setlist="status" aria-pressed="false">Секции по статусу</button></div></div>
<div class="fit" data-w="1280" data-h="800" style="max-width:1280px;aspect-ratio:1280/800"><div>${M.desk2(pal, th)}</div></div>
<p class="frame-cap">Десктоп, окно 1280 × 800: команда работает, одно сообщение в очереди. Данные синтетические.</p>
<div class="stage2" style="grid-template-columns:minmax(0,1.62fr) repeat(2,minmax(0,1fr))">
${figq(834, 1112, M.tab2(pal, th), 'Планшет 834 × 1112: при открытом треде список сворачивается в кнопку слева', 'tabf')}
${figq(390, 844, M.phone2(pal, th), 'Телефон · тред: один заголовок с подстрокой, нижней панели нет')}
${figq(390, 844, M.phoneActions(pal, th), 'Телефон · действия треда — лист по кнопке ⋯')}
</div>

<div class="debt"><h2>Сначала — вопросы шага 1</h2><p class="lead" style="margin-bottom:14px">На страницах шага 1 ни одного ответа не сохранилось, поэтому этот шаг собран на рекомендованных вариантах. Отметьте здесь — или напишите ответы словами в чат.</p>
<div class="qs"><div>
<fieldset class="q"><legend>Палитра</legend>${optq('palette', 'ink', 'Ink', 'Нейтральные поверхности, белые главные кнопки; карамель — только сигнал.', true)}${optq('palette', 'caramel', 'Caramel', 'Как сейчас.')}${optq('palette', 'iris', 'Iris', 'Фиолетовый акцент.')}${optq('palette', 'azure', 'Azure', 'Синий акцент.')}${optq('palette', 'tangerine', 'Tangerine', 'Яркий оранжевый.')}</fieldset>
<fieldset class="q"><legend>Порядок в списке чатов</legend>${optq('list-order', 'stable', 'Порядок ваш, статус — быстрый фильтр', '', true)}${optq('list-order', 'status', 'Секции по статусу', '')}</fieldset>
</div><div>
<fieldset class="q"><legend>Настройка запуска в новом чате</legend>${optq('composer-setup', 'where-above', '«Где» под заголовком, «кто» в поле', 'Так собрано поле и на этой странице.', true)}${optq('composer-setup', 'two-groups', 'Две группы внутри поля', '')}${optq('composer-setup', 'summary', 'Одна сводка и окно', '')}${optq('composer-setup', 'row', 'Строка из шести элементов', '')}</fieldset>
<fieldset class="q"><legend>Под полем нового чата</legend>${optq('start-surface', 'both', 'Fast actions и сохранённые конфигурации', '', true)}${optq('start-surface', 'fast', 'Только fast actions', '')}</fieldset>
<fieldset class="q"><legend>«По-разному на разных экранах» — про что?</legend>${optq('screens-meaning', 'pages', 'Разные страницы приложения', '')}${optq('screens-meaning', 'devices', 'Разные устройства и размеры окна', '')}${optq('screens-meaning', 'both', 'И то, и другое', '')}</fieldset>
</div></div></div>

<section><h2>Что изменилось</h2>
<div class="chg">
<div><h3>Шапка</h3><p>Название стоит один раз: в заголовке окна теперь поиск. Статус — одна метка рядом с названием. Отработанное время и стоимость — одно чтение. Из 11 значков правой полосы 4 стоят в шапке, остальные — в меню.</p></div>
<div><h3>Транскрипт</h3><p>Колонка 720px вместо всей ширины окна. Сообщение пользователя без аватара и подписи. Мысли и инструменты — по одной свёрнутой строке. Конец хода — тихая строка слева, а не по центру.</p></div>
<div><h3>Полка и очередь</h3><p>Слева ссылки и кнопки агента, справа счётчики. Очередь стоит между полкой и полем, у каждой строки написано, когда она уйдёт.</p></div>
<div><h3>Поле ввода</h3><p>Один чип «кто и на какой модели» и кольцо контекста. Кнопка справа меняется по ситуации: отправить, в очередь, стоп.</p></div>
<div><h3>Кто работает</h3><p>Плавающая карточка с аватарами над полем убрана: работающие участники — в шапке, с кольцом вокруг аватара. Нажатие открывает панель агентов.</p></div>
<div><h3>Телефон и планшет</h3><p>На телефоне один заголовок с подстрокой, нижней панели в треде нет, все действия — в листе. На планшете список чатов сворачивается, когда открыт тред.</p></div>
</div></section>

<section><h2>Все элементы и состояния</h2><p class="lead">Карточки (вопрос, одобрение, план, задачи, вызовы, артефакты) — на шаге 3, панели и окна — на шаге 4.</p>
${M.specs2(pal, th)}</section>

<section><h2>Решения этого шага</h2><p class="lead" style="margin-bottom:16px">Когда закончите — нажмите «Шаг 2 принят» в чате или напишите, что поправить.</p>
<div class="qs"><div>
<fieldset class="q"><legend>1. Действия треда</legend>${optq('thread-header', 'header', 'Четыре значка в шапке и меню ⋯', 'Изменения, браузер, терминал, панель; остальное — в меню.', true)}${optq('thread-header', 'strip', 'Оставить полосу из 11 значков справа', 'Как сейчас.')}</fieldset>
<fieldset class="q"><legend>2. Кто сейчас работает</legend>${optq('working-agents', 'header', 'Аватары в шапке с кольцом', 'Нажатие открывает панель агентов.', true)}${optq('working-agents', 'card', 'Плавающая карточка над полем', 'Как сейчас.')}</fieldset>
</div><div>
<fieldset class="q"><legend>3. Список чатов на планшете при открытом треде</legend>${optq('tablet-list', 'collapse', 'Сворачивается в кнопку', 'Треду достаётся вся ширина.', true)}${optq('tablet-list', 'keep', 'Остаётся на месте', 'Тред получает около 470px.')}</fieldset>
<fieldset class="q"><legend>4. Что поправить на этом экране</legend><textarea data-geniro-answer="notes" aria-label="Комментарии к шагу 2" placeholder="Что не так, чего не хватает, что убрать…"></textarea></fieldset>
</div></div></section>

<section><h2>Как сейчас</h2><p class="lead" style="margin-bottom:16px">Снимки со стенда на свежем main и ваш снимок с телефона.</p>
<div class="shots3"><figure><img src="${S2d}/d-long.png" alt="Текущий десктоп: открытый тред"><figcaption>Десктоп: текст во всю ширину окна, название дважды, справа 11 значков</figcaption></figure><figure><img src="${S2d}/m-sub.png" alt="Текущий телефон: тред с суб-агентами"><figcaption>Телефон: два заголовка, 8 значков внизу</figcaption></figure><figure><img src="${SP}/shots/user-phone.png" alt="Текущий телефон: тред команды, ваш снимок"><figcaption>Телефон: тред команды, ваш снимок</figcaption></figure></div></section>

<section><h2>Дальше</h2><p class="lead">Шаг 3 — карточки в транскрипте: вопрос, одобрение, план, список задач, вызовы и суб-агенты, ошибки, артефакты, галерея, графики.</p></section>
</div><script>${M.script1}</script></body></html>`;
M.css3 =
  '\n.k{background:var(--bg3);border-radius:10px;overflow:hidden;position:relative}\n.k-h{display:flex;align-items:center;gap:8px;min-height:36px;padding:0 10px 0 12px;font-size:13px;min-width:0}\n.k-h>.ic{color:var(--tx2)}\n.k-h .t{font-weight:500}\n.k-h .m{color:var(--tx3);font-size:12px;white-space:nowrap}\n.k-h .x{margin-left:auto;display:flex;align-items:center;gap:8px;color:var(--tx3);font-size:12px;white-space:nowrap;padding-left:8px}\n.k-b{padding:0 12px 12px}\n.k-f{display:flex;align-items:center;gap:8px;padding:0 12px 12px;flex-wrap:wrap}\n.k.need{box-shadow:inset 2px 0 0 var(--att)}\n.k.need .k-h>.ic:first-child{color:var(--att)}\n.k.dock{box-shadow:inset 2px 0 0 var(--att),0 0 0 1px var(--line);margin-bottom:8px}\n.btn{height:28px;padding:0 12px;border-radius:7px;font-size:12.5px;font-weight:500;display:inline-flex;align-items:center;gap:6px;white-space:nowrap;flex:none}\n.btn.p{background:var(--ac);color:var(--ac-ink)}\n.btn.s{background:var(--bg4);color:var(--tx)}\n.btn.g{color:var(--tx2);padding:0 8px}\n.btn.d{color:var(--bad);padding:0 8px}\n.btn.off{opacity:.45}\n.btn.w{flex:1;justify-content:center;height:40px;border-radius:11px;font-size:15px}\n.opt-r{display:flex;gap:10px;padding:8px 10px;border-radius:8px;align-items:flex-start}\n.opt-r.on{background:var(--bg4)}\n.opt-r .o-t{font-size:13px;font-weight:500}\n.opt-r .o-d{font-size:12.5px;color:var(--tx2);margin-top:1px}\n.rad{width:14px;height:14px;border-radius:50%;box-shadow:inset 0 0 0 1.5px var(--tx3);flex:none;margin-top:2px;display:block}\n.rad.on{box-shadow:inset 0 0 0 4.5px var(--ac)}\n.chk{width:14px;height:14px;border-radius:4px;box-shadow:inset 0 0 0 1.5px var(--tx3);flex:none;margin-top:2px;display:grid;place-items:center;color:var(--ac-ink)}\n.chk.on{background:var(--ac);box-shadow:none}\n.k-tabs{display:flex;gap:4px;padding:0 12px 6px;flex-wrap:wrap}\n.k-tab{height:24px;padding:0 9px;border-radius:12px;font-size:12px;color:var(--tx2);display:inline-flex;align-items:center;gap:5px;white-space:nowrap}\n.k-tab.on{background:var(--bg4);color:var(--tx)}\n.k-q{font-size:14px;font-weight:500;padding:2px 12px 6px}\n.k-in{min-height:32px;border-radius:8px;box-shadow:inset 0 0 0 1px var(--line);padding:0 10px;color:var(--tx3);font-size:13px;display:flex;align-items:center;gap:8px}\n.k-code{font:400 12px/1.5 var(--mono);background:var(--bg0);border-radius:8px;padding:9px 12px;white-space:pre;overflow:hidden;color:var(--tx)}\n.dif{font:400 12px/1.6 var(--mono);background:var(--bg0);border-radius:8px;overflow:hidden}\n.dif .hd{font:400 12px var(--sans);color:var(--tx2);padding:7px 12px;border-bottom:1px solid var(--line);display:flex;gap:8px;align-items:center}\n.dif .l{padding:0 12px;white-space:pre;color:var(--tx2)}\n.dif .l.a{background:color-mix(in srgb,var(--ok) 14%,transparent);color:var(--tx)}\n.dif .l.r{background:color-mix(in srgb,var(--bad) 14%,transparent);color:var(--tx)}\n.haz{display:flex;gap:8px;align-items:flex-start;font-size:12.5px;color:var(--tx);background:var(--bad-soft);border-radius:8px;padding:7px 10px;margin-top:8px}\n.haz .ic{color:var(--bad);margin-top:1px}\n.tk{display:flex;gap:9px;align-items:center;min-height:26px;font-size:13px;min-width:0}\n.tk.dn{color:var(--tx3)}.tk.dn span{text-decoration:line-through}\n.tk.dn .ic{color:var(--ok)}\n.tk.cur .ic{color:var(--run)}\n.tk .ic{color:var(--tx3)}\n.rc{display:flex;align-items:center;gap:7px;color:var(--tx2);font-size:12.5px;min-width:0}\n.rc .ic{color:var(--ok)}\n.rc.no .ic{color:var(--bad)}\n.rc b{color:var(--tx);font-weight:500}\n.ev{display:flex;align-items:center;gap:8px;color:var(--tx2);font-size:12.5px;min-width:0}\n.ev .ic{color:var(--tx3)}\n.ev b{color:var(--tx);font-weight:500}\n.art{display:flex;gap:12px;padding:0 12px 12px;align-items:flex-start}\n.art-th{width:112px;height:72px;border-radius:7px;background:var(--bg0);flex:none;padding:9px 10px;display:flex;flex-direction:column;gap:5px}\n.art-th i{height:4px;border-radius:2px;background:var(--bg4);display:block}\n.gal{display:flex;gap:8px;padding:0 12px 12px;overflow:hidden}\n.gal-i{width:156px;flex:none}\n.gal-p{height:98px;border-radius:8px;display:grid;place-items:center;color:var(--tx3)}\n.gal-c{font-size:12.5px;font-weight:500;margin-top:6px}\n.gal-d{font-size:12px;color:var(--tx2)}\n.mt{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:1px;background:var(--line);border-top:1px solid var(--line)}\n.mt>div{background:var(--bg3);padding:10px 12px}\n.mt .l{font-size:12px;color:var(--tx2)}\n.mt .v{font-size:20px;font-weight:600;letter-spacing:-.01em;margin-top:2px}\n.mt .d{font-size:12px;margin-top:1px}\n.cmp{width:100%;border-top:1px solid var(--line);font-size:12.5px}\n.cmp .r{display:grid;grid-template-columns:1.1fr 1fr 1fr 1fr;border-bottom:1px solid var(--line)}\n.cmp .r:last-child{border-bottom:0}\n.cmp .r>div{padding:7px 12px;min-width:0}\n.cmp .r.h>div{font-weight:500}\n.cmp .r>div:first-child{color:var(--tx2)}\n.cmp .pick{color:var(--ok);font-weight:500}\n.fld{display:flex;flex-direction:column;gap:5px;font-size:12.5px;color:var(--tx2)}\n.cx{padding:2px 12px 12px 56px}\n.cx-m{border-left:2px solid var(--line);padding:1px 0 1px 10px;font-size:12.5px;color:var(--tx2);margin-bottom:6px}\n.cx-m b{color:var(--tx);font-weight:500}\n.cx-in{display:flex;align-items:center;gap:8px;height:32px;border-radius:8px;background:var(--bg2);padding:0 6px 0 10px;font-size:12.5px;color:var(--tx3);margin-top:8px}\n.cx-fig{display:flex;gap:12px;font-size:11.5px;color:var(--tx3);margin-top:8px;flex-wrap:wrap}\n.a-call.sub{padding-left:56px}\n.a-state.bad{color:var(--bad)}.a-state.att{color:var(--att)}\n.a-chip.w{color:var(--warn)}\n.c-one{background:var(--bg3);border-radius:12px;box-shadow:0 0 0 1px var(--line);display:flex;align-items:center;gap:4px;padding:6px 8px 6px 12px;font-size:14px;color:var(--tx3)}\n.wait-h{display:flex;align-items:center;gap:8px;font-size:12px;color:var(--att);font-weight:500;margin-bottom:6px}\n.ap-kdock{flex:none;margin:0 10px 8px}\n.ap-kdock .k-q{font-size:15.5px}\n.ap-kdock .opt-r .o-t{font-size:15px}.ap-kdock .opt-r .o-d{font-size:13.5px}\n.ap-kdock .k-in{min-height:40px;font-size:15px}\n.ap-one{flex:none;margin:0 10px 6px;background:var(--bg3);border-radius:20px;box-shadow:0 0 0 1px var(--line);display:flex;align-items:center;gap:8px;padding:7px 7px 7px 12px;font-size:15px;color:var(--tx3)}\n.ap-body .k-h{font-size:14px;min-height:40px}.ap-body .tk{font-size:14.5px;min-height:30px}\n\n.mk{--c1:#7ba4d8;--c2:#b294d3;--c3:#8bc292}\n.k-sub{font-size:12.5px;color:var(--tx2);padding:0 12px 10px}\n.kv{display:grid;grid-template-columns:auto 1fr;gap:3px 14px;font-size:12.5px;padding:0 12px 10px}\n.kv dt{color:var(--tx3)}.kv dd{color:var(--tx);min-width:0}\n.pl{counter-reset:s;padding:0 12px 10px;font-size:13px}\n.pl>div{counter-increment:s;display:flex;gap:9px;padding:3px 0}\n.pl>div::before{content:counter(s);width:16px;height:16px;border-radius:8px;background:var(--bg4);font:500 10.5px/16px var(--sans);text-align:center;color:var(--tx2);flex:none;margin-top:2px}\n.chg-l{padding:0 12px 10px;font-size:12.5px}\n.chg-l>div{display:flex;gap:8px;padding:3px 0;align-items:baseline}\n.tag{font-size:11px;font-weight:500;border-radius:4px;padding:0 5px;line-height:17px;white-space:nowrap}\n.tag.add{background:color-mix(in srgb,var(--ok) 16%,transparent);color:var(--ok)}\n.tag.mod{background:var(--bg4);color:var(--tx2)}\n.tag.del{background:var(--bad-soft);color:var(--bad)}\n.sh-r{display:flex;align-items:center;gap:9px;min-height:36px;padding:0 8px 0 12px;font-size:12.5px;min-width:0}\n.sh-r+.sh-r{border-top:1px solid var(--line)}\n.sh-r .p{font-family:var(--mono);font-size:12px;color:var(--tx)}\n.sh-r .ic{color:var(--tx3)}\n.sh-r .st{color:var(--tx3);white-space:nowrap;display:inline-flex;align-items:center;gap:5px}\n.rec-i{display:flex;gap:9px;padding:5px 12px;font-size:12.5px;align-items:flex-start}\n.rec-g{font-size:11.5px;color:var(--tx3);font-weight:500;padding:8px 12px 2px}\n';
M.btn = (label, kind = 's', icon = '', extra = '') =>
  `<span class="btn ${kind} ${extra}">${icon ? ic3(icon, 's') : ''}${label}</span>`;
M.kh = (icon, title, meta = '', right = '') =>
  `<div class="k-h">${ic3(icon, 's')}<span class="t tr">${title}</span>${meta ? `<span class="m">${meta}</span>` : ''}${right ? `<span class="x">${right}</span>` : ''}</div>`;
M.optRow = (t, d, on = false, multi = false) =>
  `<div class="opt-r ${on ? 'on' : ''}">${multi ? `<i class="chk ${on ? 'on' : ''}">${on ? ic3('check', 'xs') : ''}</i>` : `<i class="rad ${on ? 'on' : ''}"></i>`}<div><div class="o-t">${t}</div>${d ? `<div class="o-d">${d}</div>` : ''}</div></div>`;
M.qCard = (
  o = {},
) => `<div class="k ${o.dock ? 'dock' : 'need'}">${M.kh('message-circle-question', o.who || 'claude asks', '2 questions', ic3('chevron-up', 's'))}
<div class="k-tabs"><span class="k-tab on">Fix</span><span class="k-tab">Scope</span></div>
<div class="k-q">Which fix should the login redirect take?</div>
<div class="k-b" style="padding-bottom:8px">${M.optRow('Clear the stale session', 'Sign the user out first, then send them to the sign-in page. The smaller change.', o.picked)}${M.optRow('Follow the return address', 'Keep the session and send the user back to the page they asked for.')}<div class="k-in" style="margin-top:6px">Or type your own answer…</div></div>
<div class="k-f">${M.btn('Next question', o.picked ? 'p' : 'p', '', o.picked ? '' : 'off')}<span class="m" style="font-size:12px;color:var(--tx3)">${o.picked ? '1 of 2 answered' : 'Pick an option or type an answer'}</span><span class="grow"></span>${M.btn('Decline', 'g')}</div></div>`;
M.taskCard = (open = true) =>
  `<div class="k">${M.kh('list-checks', 'Tasks', '2 of 6', ic3(open ? 'chevron-up' : 'chevron-down', 's'))}${open ? `<div class="k-b"><div class="tk dn">${ic3('circle-check', 's')}<span class="tr">Read the sign-in flow</span></div><div class="tk dn">${ic3('circle-check', 's')}<span class="tr">Reproduce the redirect loop</span></div><div class="tk cur">${ic3('loader-circle', 's')}<span class="tr"><b>Decide between the two fixes</b></span></div><div class="tk">${ic3('circle', 's')}<span class="tr">Write the fix</span></div><div class="tk">${ic3('circle', 's')}<span class="tr">Cover it with a test</span></div><div class="tk">${ic3('circle', 's')}<span class="tr">Run the full check</span></div></div>` : ''}</div>`;
M.artCard = (o = {}) =>
  `<div class="k">${M.kh('panel-top', o.title || 'Login redirect — two fixes compared', 'page · v2', `${M.btn('Open', 's')}<span class="q-ib">${ic3('ellipsis', 's')}</span>`)}${o.slim ? '' : `<div class="art"><div class="art-th"><i style="width:60%"></i><i style="width:90%"></i><i style="width:80%"></i><i style="width:40%;margin-top:6px"></i><i style="width:70%"></i></div><div class="grow" style="font-size:12.5px;color:var(--tx2);min-width:0">Both fixes side by side: what changes, what can break, how to test each.<div style="margin-top:6px;color:var(--tx3);font-size:12px">Updated 15:12 · 2 answers saved on the page</div></div></div>`}</div>`;
M.rcpt = (ok, who, what, time) =>
  `<div class="rc ${ok ? '' : 'no'}">${ic3(ok ? 'check' : 'x', 's')}<span class="nw"><b>${who}</b></span><span class="tr">${what}</span><span class="fa num nw" style="margin-left:auto;padding-left:8px">${time}</span></div>`;
M.compOne = (ph = 'Or write to move on…') =>
  `<div class="c-one">${ic3('paperclip', 'mu')}<span class="grow tr" style="margin-left:6px">${ph}</span><span class="n-chip" style="color:var(--tx)">${ic3('bot', 's')}claude ${ic3('chevron-down', 'xs fa')}</span><span class="n-send off" style="margin-left:2px">${ic3('arrow-up')}</span></div>`;
M.hdSolo = (title, pill, where, read) =>
  `<span class="t tr">${title}</span>${pill}<span class="grow"></span>${where}<span class="t-sep"></span><span class="t-read num">${read}</span><span style="width:6px"></span><span class="a-ib cnt">${ic3('file-diff')}<span class="num">2</span></span><span class="a-ib">${ic3('globe')}</span><span class="a-ib">${ic3('terminal')}</span><span class="a-ib">${ic3('panel-right')}</span><span class="a-ib">${ic3('ellipsis')}</span>`;
M.list3 = (v) => {
  M.R.r2.on = true;
  const h = M.list(v);
  M.R.r2.on = false;
  return h;
};
M.desk3 = (
  pal,
  th,
) => `<div class="mk desk" data-dir="a" data-pal="${pal}" data-th="${th}" role="img" aria-label="Десктоп: агент ждёт ответа, карточка вопроса закреплена над полем">${M.titleBar}<div class="a-body">${M.rail}${M.list3('stable')}<div class="a-main">
<div class="a-mh">${M.hdSolo('Fix the login redirect loop', pillNeed, whereAtlas, '6m · $0.42')}</div>
<div class="a-scroll"><div class="a-col">
<div class="a-user"><div class="a-bub">The sign-in page sends me back to itself after I log in. Please fix it.</div><div class="a-meta num">14:58</div></div>
<div class="a-line">${ic3('chevron-right', 's')}<span class="tr">Read 4 files, searched code, ran 1 command</span></div>
${M.artCard()}
${M.rcpt(true, 'You approved', 'pnpm test auth — in atlas-web', '15:01')}
<div class="a-prose">There are two ways to fix this. I need your choice before I change the code — the page above compares them.</div>
</div></div>
<div class="a-dock"><div>${M.qCard({ dock: true })}${M.compOne()}</div></div>
</div></div></div>`;
M.teamBlock3 =
  '<div class="a-team"><div class="a-team-h"><i data-lucide="users-round" class="ic s"></i><span>Team activity</span><span class="fa" style="font-weight:400">3 calls · 1 running · 1 queued</span></div>\n<div class="a-call"><div class="a-call-av"><span class="av m ">M</span><i data-lucide="arrow-right" class="ic xs"></i><span class="av k ">K</span></div><div class="grow"><div class="a-ct tr">Fix the idempotency key in the retry worker</div><div class="a-cs tr">Kenji · Senior Engineer — key now derives from order id + attempt group; 3 files changed</div></div><span class="a-chip">claude</span><span class="a-state ok num"><i data-lucide="check" class="ic s"></i>6m</span></div>\n<div class="a-call" style="padding-bottom:4px"><div class="a-call-av"><span class="av m ">M</span><i data-lucide="arrow-right" class="ic xs"></i><span class="av t ">T</span></div><div class="grow"><div class="a-ct tr">Regression test for the double charge</div><div class="a-cs tr">Tess · QA — running the payment suite…</div></div><span class="a-chip"><i data-lucide="list-checks" class="ic xs"></i>2/4</span><span class="a-chip">cursor · 1/3</span><span class="a-state num"><span class="spin"></span>48s</span></div>\n<div class="cx"><div class="cx-m"><b>Mira</b> — Replay a charge that timed out at the gateway, then retry it. Assert one charge.</div><div class="cx-m"><b>Tess</b> — The suite has no gateway fake with timeouts. I’m adding one, then the test.</div>\n<div class="a-team" style="background:var(--bg2);margin-top:8px"><div class="a-call" style="padding:7px 10px"><div class="a-call-av"><i data-lucide="bot" class="ic s"></i></div><div class="grow"><div class="a-ct tr" style="font-size:12.5px">Find how other suites fake the gateway</div></div><span class="a-chip">Explore</span><span class="a-state num"><span class="spin"></span>21s</span></div></div>\n<div class="cx-in"><span class="grow tr">Message Tess…</span><i data-lucide="arrow-up" class="ic s"></i></div>\n<div class="cx-fig"><span class="num">14 tools</span><span class="num">context 61k / 200k</span><span class="num">$1.20</span><span class="grow"></span><span>Show the whole conversation</span></div></div>\n<div class="a-call"><div class="a-call-av"><span class="av m ">M</span><i data-lucide="arrow-right" class="ic xs"></i><span class="av k ">K</span></div><div class="grow"><div class="a-ct tr">Review the payment_attempts migration</div><div class="a-cs tr">Kenji · Senior Engineer — starts when a turn slot frees up</div></div><span class="a-chip">claude</span><span class="a-state num fa">queued</span></div></div>';
M.tab3 = (
  pal,
  th,
) => `<div class="mk tab" data-dir="a" data-pal="${pal}" data-th="${th}" role="img" aria-label="Планшет: тред команды, один вызов развёрнут"><div class="tab-sb"><span>9:41</span><span class="row" style="gap:5px">${ic3('wifi', 's')}${ic3('battery-full')}</span></div><div class="a-body">${M.rail}<div class="a-main" style="border-radius:12px 0 0 0">
<div class="a-mh" style="padding-left:10px"><span class="a-ib">${ic3('panel-left')}</span><span class="t tr">Checkout: retry failed payments</span><span class="t-pill"><span class="spin"></span>Running</span><span class="grow"></span><span class="t-read num">2h 14m · ≈ $18.40</span><span class="avs" style="margin:0 6px 0 8px">${av3('m', 'live')}${av3('t', 'live')}${av3('k')}</span><span class="a-ib">${ic3('panel-right')}</span><span class="a-ib">${ic3('ellipsis')}</span></div>
<div class="a-scroll"><div class="a-col">
<div class="a-user"><div class="a-bub">Retries for failed card payments double-charge some customers. Find the cause, fix it and cover it with tests.</div><div class="a-meta num">15:03</div></div>
<div class="a-line">${ic3('chevron-right', 's')}<span class="tr">Read 2 files, searched code, ran 1 command</span></div>
<div class="a-prose"><div class="a-who">${av3('m')}<b>Mira</b><span>Manager</span></div>The duplicate charge comes from the retry worker minting a new idempotency key on every attempt. Here is the plan.</div>
${M.rcpt(true, 'You approved the plan', '5 steps — fix the key, test, review the migration', '15:06')}
${M.taskCard(true)}
${M.teamBlock3}
<div class="a-live"><span class="spin"></span><span class="shim tr">Mira is waiting for Tess</span><span class="fa num nw">48s</span></div>
</div></div>
<div class="a-dock"><div>${M.shelf2(false)}${M.compWorking}</div></div>
</div></div></div>`;
M.phone3q = (
  pal,
  th,
) => `<div class="mk phone" data-dir="a" data-pal="${pal}" data-th="${th}" role="img" aria-label="Телефон: карточка вопроса закреплена над полем">${M.statusBar}
<div class="ap-th"><span class="ap-ib">${ic3('chevron-left', 'l')}</span><div class="grow"><div class="t tr">Fix the login redirect loop</div><div class="s"><span class="att row" style="gap:5px">${ic3('message-circle-question', 'xs')}Needs your answer</span><span class="num">· 6m</span></div></div><span class="ap-ib">${ic3('ellipsis', 'l')}</span></div>
<div class="ap-body"><div class="a-user"><div class="a-bub">The sign-in page sends me back to itself after I log in. Please fix it.</div></div>
<div class="a-prose">There are two ways to fix this. I need your choice before I change the code.</div></div>
<div class="ap-kdock">${M.qCard({ dock: true, picked: true })}</div>
<div class="ap-one">${ic3('paperclip', 'l mu')}<span class="grow tr">Or write to move on…</span><span class="n-send off">${ic3('arrow-up')}</span></div>
${M.homeBar}</div>`;
M.phone3a = (
  pal,
  th,
) => `<div class="mk phone" data-dir="a" data-pal="${pal}" data-th="${th}" role="img" aria-label="Телефон: карточка одобрения команды">${M.statusBar}
<div class="ap-th"><span class="ap-ib">${ic3('chevron-left', 'l')}</span><div class="grow"><div class="t tr">Migrate billing webhooks to v2</div><div class="s"><span class="att row" style="gap:5px">${ic3('shield-check', 'xs')}Needs your approval</span><span class="num">· 12m</span></div></div><span class="ap-ib">${ic3('ellipsis', 'l')}</span></div>
<div class="ap-body"><div class="a-line">${ic3('chevron-right', 's')}<span class="tr">Read 6 files, edited 2 files</span></div>
<div class="a-prose">The handlers are ported. I need to run the migration on staging to check the new signature column.</div>
${M.taskCard(false)}</div>
<div class="ap-kdock"><div class="k dock">${M.kh('shield-check', 'codex wants to run a command')}
<div class="k-b" style="padding-bottom:10px"><div class="k-code">pnpm db:migrate --env staging</div><div style="font-size:13px;color:var(--tx2);margin-top:8px" class="row">${ic3('folder', 's')}<span class="tr">~/code/geniro-app</span></div><div class="haz">${ic3('triangle-alert', 's')}<span>Writes to a database outside this folder.</span></div></div>
<div class="k-f" style="flex-direction:column;align-items:stretch;gap:6px"><div class="row" style="gap:6px">${M.btn('Approve', 'p', '', 'w')}${M.btn('Deny', 's', '', 'w')}</div><span class="btn g" style="justify-content:center;height:34px;font-size:14px">Allow for this session</span></div></div></div>
<div class="ap-one">${ic3('paperclip', 'l mu')}<span class="grow tr">Or write to move on…</span><span class="n-send off">${ic3('arrow-up')}</span></div>
${M.homeBar}</div>`;
M.specs3 = (pal, th) =>
  s3src(pal, th)
    .replace(
      '<span class="tag chg">changed</span>',
      '<span class="tag mod">changed</span>',
    )
    .replace(
      /<div class="pl">([\s\S]*?)<\/div><div class="k-f">/,
      (m, inner) =>
        '<div class="pl">' +
        inner.replace(/<div>([\s\S]*?)<\/div>/g, '<div><span>$1</span></div>') +
        '</div><div class="k-f">',
    )
    .replace(
      '<div class="n-note" style="margin:0;align-items:center">',
      '<div class="n-note" style="align-items:center">',
    );
M.page3 = (
  pal = 'ink',
  th = 'dark',
) => `<!doctype html><html lang="ru"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>Редизайн Geniro — шаг 3</title>
<link href="https://fonts.googleapis.com/css2?family=Inter:wght@400;500;600;700&family=JetBrains+Mono:wght@400;500&display=swap" rel="stylesheet">
<script src="https://cdn.jsdelivr.net/npm/lucide@1.52.0/dist/umd/lucide.min.js"></script>
<style>${M.cssPage1}${M.cssBase}${M.cssALayout}${M.cssPal}${M.css1}${M.cssV}${M.css2}${M.css3}
.shots4{display:grid;grid-template-columns:repeat(3,minmax(0,1.6fr)) minmax(0,.62fr);gap:12px;align-items:start}
@container (max-width:760px){.shots4{grid-template-columns:minmax(0,1fr) minmax(0,1fr)}}
.shots4 figure{margin:0}.shots4 img{width:100%;height:auto;display:block;border-radius:8px;border:1px solid var(--pg-bd)}.shots4 figcaption{font-size:12px;color:var(--pg-mu);margin-top:5px}
.anat{display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:14px 28px;margin-top:14px}
@container (max-width:900px){.anat{grid-template-columns:repeat(2,minmax(0,1fr))}}
@container (max-width:480px){.anat{grid-template-columns:minmax(0,1fr)}}
.anat h3{margin:0 0 3px}.anat p{color:var(--pg-mu);font-size:14px}
</style></head><body><div class="pg">
<div class="eyebrow">Редизайн Geniro · шаг 3 из 13</div>
<h1>Chats: карточки в транскрипте</h1>
<p class="lead">Палитра Ink и остальные ваши ответы применены. Здесь — всё, что агент рисует в треде помимо текста: около двадцати видов карточек и строк, собранных в одну анатомию. Сначала три живых экрана, затем каждый вид со всеми состояниями.</p>
<div class="picked"><span>Палитра <b>Ink</b></span><span>Список <b>ваш порядок + фильтры</b></span><span>Новый чат <b>«где» над полем, «кто» в поле</b></span><span>Шапка треда <b>4 значка и меню</b></span><span>Кто работает <b>аватары в шапке</b></span><span>«По-разному» <b>про разные страницы</b></span></div>
<div class="bar"><div class="seg" role="group" aria-label="Тема макета"><button type="button" data-setth="dark" aria-pressed="true">Тёмная</button><button type="button" data-setth="light" aria-pressed="false">Светлая</button></div></div>
<div class="fit" data-w="1280" data-h="800" style="max-width:1280px;aspect-ratio:1280/800"><div>${M.desk3(pal, th)}</div></div>
<p class="frame-cap">Десктоп: агент ждёт ответа. Карточка вопроса закреплена над полем, поле сжато до одной строки. Данные синтетические.</p>
<div class="stage2" style="grid-template-columns:minmax(0,1.62fr) repeat(2,minmax(0,1fr))">
${figz(834, 1112, M.tab3(pal, th), 'Планшет: тред команды — принятый план, задачи, вызовы; один вызов развёрнут', 'tabf')}
${figz(390, 844, M.phone3q(pal, th), 'Телефон · вопрос: вариант выбран, главная кнопка активна')}
${figz(390, 844, M.phone3a(pal, th), 'Телефон · одобрение команды: кнопки во всю ширину')}
</div>

<section><h2>Одна анатомия вместо двадцати</h2><p class="lead">Сейчас у каждого вида карточки своя рамка, своя шапка и свои кнопки. Предложение — четыре типа элементов на весь транскрипт.</p>
<div class="anat">
<div><h3>Ждёт вас</h3><p>Полоса слева цветом сигнала, одна главная кнопка, отказ справа. Закреплена над полем, пока не ответите. После ответа — одна строка.</p></div>
<div><h3>Работа</h3><p>Блок со строками: вызовы, суб-агенты, команды, мониторы, задачи. Состояние — справа, подробности — по нажатию на строку.</p></div>
<div><h3>Результат</h3><p>Шапка «значок, название, мета» и одно действие. Страница, галерея, график, показатели, сравнение, форма.</p></div>
<div><h3>Событие</h3><p>Тихая строка: значок, что произошло, время. Веха, память, заметка, цель, pull request, стадия.</p></div>
</div></section>

<section><h2>Все виды и состояния</h2><p class="lead">Каждый фрагмент — в натуральную величину. Панели и окна, которые открываются из карточек, — на шаге 4.</p>
${M.specs3(pal, th)}</section>

<section><h2>Решения этого шага</h2><p class="lead" style="margin-bottom:16px">Когда закончите — нажмите «Шаг 3 принят» в чате или напишите, что поправить.</p>
<div class="qs"><div>
<fieldset class="q"><legend>1. Карточка после вашего ответа</legend>${optz('answered-cards', 'receipt', 'Сворачивается в одну строку', '«You approved · pnpm db:migrate · 15:31». Разворачивается по нажатию.', true)}${optz('answered-cards', 'full', 'Остаётся целиком с отметкой', 'Как сейчас: вся карточка и «✓ approved» внизу.')}</fieldset>
<fieldset class="q"><legend>2. Вызовы команды</legend>${optz('calls-view', 'rows', 'Строки одного блока «Team activity»', 'Развёрнутый вызов раскрывается внутри блока.', true)}${optz('calls-view', 'cards', 'Отдельная карточка на каждый вызов', 'Как сейчас.')}</fieldset>
<fieldset class="q"><legend>3. Поле ввода, пока карточка ждёт ответа</legend>${optz('waiting-composer', 'one-line', 'Сжимается до одной строки', 'Карточке и транскрипту остаётся больше места.', true)}${optz('waiting-composer', 'full', 'Остаётся в полный рост', 'Как сейчас.')}</fieldset>
</div><div>
<fieldset class="q"><legend>4. Аргументы инструмента в карточке одобрения</legend>${optz('tool-args', 'rows', 'Строками «поле — значение», сырой JSON по кнопке', '', true)}${optz('tool-args', 'json', 'Сырым JSON', 'Как сейчас.')}</fieldset>
<fieldset class="q"><legend>5. События (веха, память, заметка, цель)</legend>${optz('event-rows', 'rows', 'Тихие строки одного вида', '', true)}${optz('event-rows', 'cards', 'Отдельные карточки', '')}</fieldset>
<fieldset class="q"><legend>6. Что поправить на этом экране</legend><textarea data-geniro-answer="notes" aria-label="Комментарии к шагу 3" placeholder="Какой карточки не хватает, что перегружено, что убрать…"></textarea></fieldset>
</div></div></section>

<section><h2>Как сейчас</h2><p class="lead" style="margin-bottom:16px">Снимки со стенда и ваш снимок с телефона.</p>
<div class="shots4"><figure><img src="${SP}/s3/d-question.png" alt="Текущая карточка вопроса"><figcaption>Вопрос: вкладки, рамка, три кнопки разного вида</figcaption></figure><figure><img src="${SP}/s3/d-approval.png" alt="Текущая карточка одобрения"><figcaption>Одобрение: аргументы сырым JSON</figcaption></figure><figure><img src="${SP}/s3/d-fanout.png" alt="Текущие задачи, суб-агенты и ошибка"><figcaption>Задачи, суб-агенты, ошибка — три разных рамки</figcaption></figure><figure><img src="${SP}/s3/user-phone.png" alt="Текущие карточки вызовов на телефоне"><figcaption>Вызовы на телефоне</figcaption></figure></div></section>

<section><h2>Дальше</h2><p class="lead">Шаг 4 — панели и окна треда: агенты, контекст, таймлайн, изменения и ревью, браузер, терминал, поиск, заметки, «куда ушло время».</p></section>
</div><script>${M.script1}</script></body></html>`;
M.css4 =
  '\n.ins{width:360px;flex:none;background:var(--bg1);border-left:1px solid var(--line);display:flex;flex-direction:column;min-height:0;min-width:0}\n.ins-t{display:flex;align-items:center;gap:2px;height:46px;padding:0 6px 0 8px;border-bottom:1px solid var(--line);flex:none}\n.ins-tab{height:28px;padding:0 9px;border-radius:7px;font-size:12.5px;color:var(--tx2);display:inline-flex;align-items:center;gap:6px;white-space:nowrap;font-weight:500}\n.ins-tab.on{background:var(--bg4);color:var(--tx)}\n.ins-tab .n{color:var(--tx3);font-weight:400}\n.ins-b{flex:1;min-height:0;overflow:hidden;padding:12px 12px 14px;display:flex;flex-direction:column;gap:16px}\n.ins-b>*{flex:none}\n.ins-h{font-size:11.5px;font-weight:500;color:var(--tx3);display:flex;align-items:center;gap:6px;margin:0 2px 6px}\n.ins-h .n{font-weight:400}\n.ins-h .lnk{margin-left:auto;color:var(--tx2);font-weight:400}\n.ag{background:var(--bg3);border-radius:10px;padding:10px 12px}\n.ag+.ag{margin-top:6px}\n.ag-n{font-size:13px;font-weight:500}\n.ag-r{font-size:12px;color:var(--tx3)}\n.ag-s{font-size:12px;color:var(--tx2);margin-top:6px;display:flex;align-items:center;gap:6px;min-width:0}\n.ag-f{display:flex;gap:10px;font-size:11.5px;color:var(--tx3);margin-top:6px;align-items:center}\n.ag-f .q-ib{width:22px;height:22px}\n.irow{display:flex;align-items:center;gap:8px;min-height:30px;font-size:12.5px;min-width:0;padding:0 2px}\n.irow .ic{color:var(--tx3)}\n.irow .r{margin-left:auto;padding-left:8px;color:var(--tx3);font-size:12px;white-space:nowrap;display:flex;align-items:center;gap:6px}\n.irow .p{font-family:var(--mono);font-size:12px}\n.irow+.irow{box-shadow:inset 0 1px 0 var(--line)}\n.gring{width:44px;height:44px;border-radius:50%;background:conic-gradient(var(--ok) calc(var(--p)*1%),var(--bg4) 0);-webkit-mask:radial-gradient(circle,transparent 15px,#000 15.5px);mask:radial-gradient(circle,transparent 15px,#000 15.5px);flex:none;display:block}\n.stg{display:flex;gap:3px;margin:8px 0 6px}\n.stg i{flex:1;height:4px;border-radius:2px;background:var(--bg4);display:block}\n.stg i.d{background:var(--ok)}.stg i.c{background:var(--run)}\n.tlr{display:flex;gap:10px;font-size:12.5px;padding:5px 2px;min-width:0}\n.tlr .tm{color:var(--tx3);font-size:11.5px;width:38px;flex:none;padding-top:1px;font-variant-numeric:tabular-nums}\n.tlr .ic{color:var(--tx3);margin-top:1px}\n.tlr .d{color:var(--tx2)}\n.cb{height:8px;border-radius:4px;background:var(--bg4);overflow:hidden;display:flex;margin:10px 0 10px}\n.cb i{display:block;height:100%}\n.lg{display:flex;align-items:center;gap:8px;font-size:12.5px;min-height:26px;padding:0 2px}\n.lg i{width:8px;height:8px;border-radius:2px;display:block;flex:none}\n.lg .r{margin-left:auto;color:var(--tx2);font-variant-numeric:tabular-nums}\n.note-a{min-height:120px;border-radius:9px;background:var(--bg3);padding:10px 12px;font-size:13px;line-height:1.5;color:var(--tx)}\n.tn{padding:7px 2px;font-size:12.5px}\n.tn+.tn{box-shadow:inset 0 1px 0 var(--line)}\n.tn .k1{font-size:11px;font-weight:500;border-radius:4px;padding:0 5px;line-height:17px;background:var(--bg4);color:var(--tx2);margin-right:6px}\n.tn .w{color:var(--tx3);font-size:11.5px;margin-top:2px}\n.fr{display:flex;align-items:center;gap:8px;min-height:28px;font-size:12.5px;padding:0 2px;min-width:0}\n.fr .p{font-family:var(--mono);font-size:12px}\n.fr .r{margin-left:auto;font-size:12px;white-space:nowrap;display:flex;gap:6px;font-variant-numeric:tabular-nums}\n.bw{flex:none;background:var(--bg1);border-left:1px solid var(--line);display:flex;flex-direction:column;min-width:0}\n.bw-t{display:flex;align-items:center;gap:4px;height:38px;padding:0 6px 0 8px;flex:none}\n.bw-tab{height:26px;padding:0 9px;border-radius:7px;font-size:12px;color:var(--tx2);display:inline-flex;align-items:center;gap:7px;white-space:nowrap;min-width:0;max-width:170px}\n.bw-tab.on{background:var(--bg4);color:var(--tx)}\n.bw-a{display:flex;align-items:center;gap:4px;height:38px;padding:0 8px;border-bottom:1px solid var(--line);flex:none}\n.bw-url{flex:1;min-width:0;height:26px;border-radius:13px;background:var(--bg3);display:flex;align-items:center;gap:8px;padding:0 10px;font-size:12px;color:var(--tx2)}\n.bw-pg{flex:1;min-height:0;background:#fff;color:#1b1b1b;padding:22px 26px;overflow:hidden;font-family:var(--sans)}\n.bw-pg h4{font-size:19px;font-weight:650;margin-bottom:8px;color:#111}\n.bw-pg p{font-size:13px;line-height:1.55;color:#444;margin-bottom:8px}\n.bw-pg pre{font:400 11.5px/1.5 var(--mono);background:#f3f4f6;border-radius:6px;padding:9px 11px;color:#222;white-space:pre;overflow:hidden}\n.tm-d{flex:none;background:var(--bg0);border-top:1px solid var(--line);display:flex;flex-direction:column}\n.tm-t{display:flex;align-items:center;gap:4px;height:34px;padding:0 8px;flex:none}\n.tm-b{font:400 12px/1.6 var(--mono);padding:2px 14px 12px;color:var(--tx2);white-space:pre;overflow:hidden}\n.fnd{display:flex;align-items:center;gap:8px;height:30px;border-radius:8px;background:var(--bg3);box-shadow:0 0 0 1px var(--line);padding:0 6px 0 10px;font-size:13px;min-width:0}\n.sheet{background:var(--bg2);border-radius:14px;box-shadow:0 0 0 1px var(--line),0 24px 60px rgba(0,0,0,.4);overflow:hidden}\n.sheet-h{display:flex;align-items:center;gap:10px;height:48px;padding:0 10px 0 18px;border-bottom:1px solid var(--line)}\n.sheet-h .t{font-size:14px;font-weight:600}\n.kp{display:flex;gap:0;border-bottom:1px solid var(--line)}\n.kp>div{flex:1;padding:12px 18px;min-width:0}\n.kp>div+div{box-shadow:inset 1px 0 0 var(--line)}\n.kp .l{font-size:11.5px;color:var(--tx3)}\n.kp .v{font-size:19px;font-weight:600;letter-spacing:-.01em;margin-top:2px;white-space:nowrap}\n.insg{display:flex;gap:8px;padding:12px 18px 0;flex-wrap:wrap}\n.insg>div{flex:1;min-width:220px;background:var(--att-soft);border-radius:9px;padding:8px 12px;font-size:12.5px}\n.insg b{font-weight:500}\n.insg .s{color:var(--tx2);font-size:12px}\n.wf{padding:12px 18px}\n.ln{display:grid;grid-template-columns:120px 1fr 70px;align-items:center;gap:10px;min-height:30px;font-size:12.5px}\n.ln .trk{position:relative;height:14px;border-radius:3px;background:var(--bg3)}\n.ln .trk i{position:absolute;top:0;height:100%;border-radius:3px;display:block}\n.ln .c{color:var(--tx2);text-align:right;font-variant-numeric:tabular-nums}\n.tbl{width:100%;font-size:12.5px}\n.tbl .r{display:grid;grid-template-columns:1.4fr .6fr .8fr .8fr .8fr .6fr;border-top:1px solid var(--line)}\n.tbl .r>div{padding:7px 18px;min-width:0;white-space:nowrap}\n.tbl .r>div:not(:first-child){text-align:right;font-variant-numeric:tabular-nums}\n.tbl .r.h>div{color:var(--tx3);font-size:11.5px}\n.rv{display:flex;min-height:0}\n.rv-l{width:260px;flex:none;border-right:1px solid var(--line);padding:10px 8px}\n.rv-m{flex:1;min-width:0;padding:12px 16px}\n.cm{background:var(--bg3);border-radius:9px;padding:9px 12px;font-size:12.5px;margin:6px 0 8px 28px}\n.cm .w{color:var(--tx3);font-size:11.5px;margin-bottom:2px}\n.ap-pg{flex:1;min-height:0;overflow:hidden;padding:6px 14px 0;display:flex;flex-direction:column;gap:14px}\n.ap-pg>*{flex:none}\n.ap-pg .ag-n{font-size:15px}.ap-pg .ag-s{font-size:13.5px}.ap-pg .ag-r{font-size:13px}.ap-pg .ag-f{font-size:12.5px}\n.ap-pg .irow,.ap-pg .tlr,.ap-pg .lg{font-size:14.5px;min-height:38px}\n.ap-pg .ins-h{font-size:12.5px}\n.ap-seg{display:flex;gap:4px;padding:0 12px 6px;flex:none;overflow:hidden}\n.ap-seg .ins-tab{height:32px;border-radius:16px;font-size:14px;padding:0 13px}\n.scrim{position:absolute;inset:0;background:rgba(0,0,0,.45);z-index:2}\n.ins.over{position:absolute;right:0;top:26px;bottom:0;z-index:3;box-shadow:-20px 0 60px rgba(0,0,0,.35);border-radius:14px 0 0 0}\n\n.a-main.nar .a-col,.a-main.nar .a-dock>div{width:100%}\n.a-main.nar .a-scroll{padding:16px 16px 0}.a-main.nar .a-dock{padding:10px 16px 14px}\n.a-main.nar .a-mh{padding:0 8px 0 16px}\n.a-ib.act{background:var(--bg4);color:var(--tx)}\n.colw{flex:1;min-width:0;display:flex;flex-direction:column}\n.roww{flex:1;min-height:0;display:flex}\n\n.ins-h .lnk{display:inline-flex;align-items:center;gap:4px;white-space:nowrap}\n.tlr>div{min-width:0}\n';
M.insTabs = (on, o = {}) =>
  `<div class="ins-t">${[
    ['Agents', 3],
    ['Progress', ''],
    ['Changes', 3],
    ['Context', ''],
    ['Notes', 12],
  ]
    .map(
      ([t, n]) =>
        `<span class="ins-tab ${t === on ? 'on' : ''}">${t}${n && t === on ? ` <span class="n num">${n}</span>` : ''}</span>`,
    )
    .join(
      '',
    )}<span class="grow"></span>${o.noClose ? '' : `<span class="a-ib">${i4('x')}</span>`}</div>`;
M.agCard = (k, name, role, cli, state, ctx, figs, live = true) =>
  `<div class="ag"><div class="row">${a4(k, 'lg' + (live ? '' : ''))}<div class="grow"><div class="row" style="gap:6px"><span class="ag-n tr">${name}</span><span class="ag-r tr">${role}</span></div><div class="ag-r tr">${cli}</div></div>${ctx ? `<span class="ring" style="--p:${ctx[0]}"></span><span class="ag-r num nw">${ctx[1]}</span>` : ''}</div><div class="ag-s">${state}</div><div class="ag-f"><span class="num">${figs}</span><span class="grow"></span><span class="q-ib">${i4('message-square', 's')}</span><span class="q-ib">${i4('terminal', 's')}</span><span class="q-ib">${i4('plug', 's')}</span></div></div>`;
M.tabAgents =
  () => `<div><div class="ins-h">Members <span class="n">3 · 2 working</span></div>
${M.agCard('m', 'Mira', 'Manager', 'claude · fable', '<span class="spin"></span><span class="tr">waiting for Tess</span><span class="fa num" style="margin-left:auto">48s</span>', [16, '156k / 1M'], '31 tools · $9.40 · 6 turns')}
${M.agCard('t', 'Tess', 'QA', 'cursor · gpt-5 · slot 1 of 3', '<span class="spin"></span><span class="tr">running the payment suite…</span><span class="fa num" style="margin-left:auto">48s</span>', [30, '61k / 200k'], '14 tools · $1.20 · tasks 2/4')}
${M.agCard('k', 'Kenji', 'Senior Engineer', 'claude · sonnet', `${i4('check', 's ok')}<span class="tr">finished: key derives from order id + group</span>`, [44, '88k / 200k'], '22 tools · $7.80 · 1 queued')}</div>
<div><div class="ins-h">Sub-agents <span class="n">1 running</span></div><div class="irow">${i4('bot', 's')}<span class="tr">Find how other suites fake the gateway</span><span class="r"><span class="spin"></span><span class="num">21s</span></span></div></div>
<div><div class="ins-h">Processes <span class="n">4 · 1.3 GB</span><span class="lnk">Stop all</span></div><div class="irow">${i4('cpu', 's')}<span class="p tr">claude</span><span class="r num">pid 4402 · 512 MB</span></div><div class="irow">${i4('cpu', 's')}<span class="p tr">cursor-agent</span><span class="r num">pid 4431 · 460 MB</span></div><div class="irow">${i4('terminal', 's')}<span class="p tr">pnpm test payments --watch</span><span class="r num">214 MB</span></div></div>`;
M.tabProgress =
  () => `<div><div class="ins-h">Goals <span class="n">5 of 8</span><span class="lnk">Add a goal</span></div><div class="row" style="align-items:flex-start;gap:12px"><i class="gring" style="--p:62"></i><div class="grow"><div class="tk dn">${i4('circle-check', 's')}<span class="tr">The failing spec passes</span></div><div class="tk dn">${i4('circle-check', 's')}<span class="tr">One charge per order under retries</span></div><div class="tk">${i4('circle', 's')}<span class="tr">Pull request merged</span></div><div class="fa" style="font-size:12px;margin-top:2px">Show all 8</div></div></div></div>
<div><div class="ins-h">Stage <span class="n">3 of 7</span><span class="lnk">All stages</span></div><div style="font-size:13px;font-weight:500">Build <span class="fa" style="font-weight:400">· Kenji, Tess</span></div><div class="stg"><i class="d"></i><i class="d"></i><i class="c"></i><i></i><i></i><i></i><i></i></div><div class="fa" style="font-size:12px">Next: Review · Mira</div></div>
<div><div class="ins-h">Timeline<span class="lnk"><span class="ins-tab on" style="height:22px;font-size:11.5px;padding:0 7px">Key steps</span> <span class="ins-tab" style="height:22px;font-size:11.5px;padding:0 7px">Everything</span></span></div>
<div class="tlr"><span class="tm">15:44</span>${i4('git-pull-request', 's')}<div><div>Pull request opened</div><div class="d">#482 Fix the idempotency key</div></div></div>
<div class="tlr"><span class="tm">15:40</span>${i4('target', 's')}<div><div>Goal closed</div><div class="d">The failing spec passes</div></div></div>
<div class="tlr"><span class="tm">15:09</span>${i4('flag', 's')}<div><div>Found the cause</div><div class="d">A new key on every attempt</div></div></div>
<div class="tlr"><span class="tm">15:06</span>${i4('check', 's')}<div><div>You approved the plan</div></div></div>
<div class="tlr"><span class="tm">15:03</span>${i4('message-square', 's')}<div><div>You wrote</div><div class="d tr">Retries for failed card payments double-charge…</div></div></div></div>`;
M.tabChanges =
  () => `<div><div class="ins-h">Pull requests <span class="n">2</span></div><div class="irow"><i class="pr-dot" style="background:var(--ok)"></i><span class="tr"><b>#482</b> Fix the idempotency key</span><span class="r"><span class="ok">${i4('check', 'xs')}</span>checks</span></div><div class="irow"><i class="pr-dot" style="background:#b294d3"></i><span class="tr"><b>#479</b> Refactor the crawler queue</span><span class="r">merged</span></div></div>
<div><div class="ins-h">Changed files <span class="n">3 · since the thread started</span></div>
<div class="fr">${i4('file-pen', 's fa')}<span class="p tr">src/payments/retry-worker.ts</span><span class="r"><span class="ok">+18</span><span class="bad">−6</span></span></div>
<div class="fr">${i4('file-pen', 's fa')}<span class="p tr">src/payments/payment-attempts.repo.ts</span><span class="r"><span class="ok">+42</span><span class="bad">−12</span></span></div>
<div class="fr">${i4('file-plus', 's fa')}<span class="p tr">src/payments/retry-worker.spec.ts</span><span class="r"><span class="ok">+64</span></span></div>
<div class="row" style="margin-top:10px">${M.btn('Review changes', 'p')}<span class="fa" style="font-size:12px">2 comments not sent</span></div></div>
<div><div class="ins-h">Work folder</div><div class="irow">${i4('folder', 's')}<span class="p tr">~/code/atlas-web</span><span class="r">${i4('git-branch', 'xs')}fix/retry-keys</span></div></div>`;
M.tabContext =
  () => `<div><div class="ins-h">Context of <span class="n-chip" style="height:22px;color:var(--tx);margin:-2px 0 -2px -4px">${a4('m')}Mira ${i4('chevron-down', 'xs fa')}</span></div><div class="row" style="align-items:baseline;gap:8px"><span style="font-size:22px;font-weight:600;letter-spacing:-.01em" class="num">156k</span><span class="mu num">of 1M · 16%</span></div>
<div class="cb"><i style="width:2%;background:var(--c1)"></i><i style="width:3%;background:var(--c2)"></i><i style="width:1%;background:var(--c3)"></i><i style="width:10%;background:var(--tx2)"></i></div>
<div class="lg"><i style="background:var(--c1)"></i>Instructions<span class="r">18k</span></div><div class="lg"><i style="background:var(--c2)"></i>Tools and MCP<span class="r">27k</span></div><div class="lg"><i style="background:var(--c3)"></i>Memory<span class="r">6k</span></div><div class="lg"><i style="background:var(--tx2)"></i>Messages<span class="r">105k</span></div><div class="lg"><i style="background:var(--bg4)"></i>Free<span class="r">844k</span></div></div>
<div><div class="ins-h">Compaction</div><div class="irow">${i4('minimize-2', 's')}<span>Auto-compact at 90%</span><span class="r">${M.btn('Compact now', 's')}</span></div><div class="irow">${i4('history', 's')}<span>Last compacted</span><span class="r num">14:20 · 412k → 38k</span></div></div>`;
M.tabNotes =
  () => `<div><div class="ins-h">Your notes <span class="n">only you see these</span></div><div class="note-a">Ask Mira to split the migration into its own pull request.<br>Check staging before the release train on Thursday.<span style="display:inline-block;width:1px;height:15px;background:var(--tx);vertical-align:-2px;margin-left:1px"></span></div><div class="fa" style="font-size:11.5px;margin:6px 2px 0">Saved as you type · never sent to the agent</div></div>
<div><div class="ins-h">Team notes <span class="n">12</span><span class="lnk">All kinds ${i4('chevron-down', 'xs')}</span></div>
<div class="tn"><span class="k1">decision</span>Keep the idempotency key on the order plus the attempt group.<div class="w">Mira · 15:14</div></div>
<div class="tn"><span class="k1">pitfall</span>The payment suite has no gateway fake with timeouts.<div class="w">Tess · 15:22</div></div>
<div class="tn"><span class="k1">pointer</span>Retry worker entry: src/payments/retry-worker.ts<div class="w">Kenji · 15:08</div></div></div>`;
M.ins = (tab, extra = '') =>
  extra === 'over'
    ? `<div class="ins over" style="width:404px">${M.insTabs(tab)}<div class="ins-b">${M['tab' + tab]()}</div></div>`
    : `<div class="ins ${extra}">${M.insTabs(tab, { noClose: true })}<div class="ins-b">${M['tab' + tab]()}</div></div>`;
M.flow4 = () => `
<div class="a-user"><div class="a-bub">Retries for failed card payments double-charge some customers. Find the cause, fix it and cover it with tests.</div><div class="a-meta num">15:03</div></div>
<div class="a-line">${i4('chevron-right', 's')}<span class="tr">Read 2 files, searched code, ran 1 command</span></div>
<div class="a-prose"><div class="a-who">${a4('m')}<b>Mira</b><span>Manager</span></div>The duplicate charge comes from the retry worker minting a new idempotency key on every attempt. Kenji fixes the key derivation, Tess writes the regression test.</div>
<div class="a-team"><div class="a-team-h">${i4('users-round', 's')}<span>Team activity</span><span class="fa" style="font-weight:400">2 calls · 1 running</span></div>
<div class="a-call"><div class="a-call-av">${a4('m')}${i4('arrow-right', 'xs')}${a4('k')}</div><div class="grow"><div class="a-ct tr">Fix the idempotency key in the retry worker</div><div class="a-cs tr">Kenji — key now derives from order id + attempt group</div></div><span class="a-state ok num">${i4('check', 's')}6m</span></div>
<div class="a-call"><div class="a-call-av">${a4('m')}${i4('arrow-right', 'xs')}${a4('t')}</div><div class="grow"><div class="a-ct tr">Regression test for the double charge</div><div class="a-cs tr">Tess — running the payment suite…</div></div><span class="a-state num"><span class="spin"></span>48s</span></div></div>
<div class="a-live"><span class="spin"></span><span class="shim tr">Mira is waiting for Tess</span><span class="fa num nw">48s</span></div>`;
M.dock4 =
  '<div class="a-dock"><div><div class="a-shelf"><span class="a-pill"><i data-lucide="git-pull-request" class="ic s"></i>#482 <span class="ok">open</span></span><span class="grow"></span><span class="a-stat num"><i data-lucide="list-checks" class="ic s"></i>2/6</span><span class="a-stat num"><i data-lucide="flag" class="ic s"></i>3/7</span><span class="a-stat num"><i data-lucide="target" class="ic s"></i>5/8</span></div><div class="a-comp"><div class="a-ph">Working — your message will queue…</div><div class="row" style="gap:2px;margin-left:-6px"><i data-lucide="paperclip" class="ic mu"></i><span style="width:6px"></span><span class="n-chip"><span class="av m ">M</span>Mira <span class="sep">·</span> <span class="mut">fable</span> <i data-lucide="chevron-down" class="ic xs fa"></i></span><span class="c-ctx "><span class="ring " style="--p:16"></span><span class="num">156k / 1M</span></span><span class="grow"></span><span class="c-stop"><i data-lucide="square" class="ic xs"></i></span></div></div></div></div>';
M.desk4a = (pal, th) =>
  `<div class="mk desk" data-dir="a" data-pal="${pal}" data-th="${th}" role="img" aria-label="Десктоп: тред и инспектор со вкладкой Agents">${M.titleBar}<div class="a-body">${M.rail}${M.list2('stable')}<div class="a-main nar">${hdNar({ on: 'ins' })}<div class="a-scroll"><div class="a-col">${M.flow4()}</div></div>${M.dock4}</div>${M.ins('Agents')}</div></div>`;
M.browserPane = (
  w = '',
) => `<div class="bw" ${w ? `style="width:${w}"` : ''}><div class="bw-t"><span class="bw-tab on"><i class="l-gd" style="background:#93c89b"></i><span class="tr">Idempotent requests — Stripe</span>${i4('x', 'xs fa')}</span><span class="bw-tab"><i class="l-gd" style="background:var(--tx3)"></i><span class="tr">localhost:3000</span></span><span class="a-ib">${i4('plus')}</span><span class="grow"></span><span class="a-ib">${i4('maximize-2')}</span><span class="a-ib">${i4('x')}</span></div>
<div class="bw-a"><span class="a-ib">${i4('arrow-left')}</span><span class="a-ib" style="opacity:.4">${i4('arrow-right')}</span><span class="a-ib">${i4('rotate-cw')}</span><div class="bw-url">${i4('lock', 'xs')}<span class="tr grow">docs.stripe.com/api/idempotent_requests</span><span class="row nw" style="gap:5px;color:var(--tx3)">${a4('t')}Tess is reading</span></div><span class="a-ib">${i4('ellipsis')}</span></div>
<div class="bw-pg"><h4>Idempotent requests</h4><p>The API supports idempotency for safely retrying requests without accidentally performing the same operation twice.</p><p>To perform an idempotent request, provide an additional <b>Idempotency-Key</b> header to the request.</p><pre>curl https://api.example.com/v1/charges \\
  -H "Idempotency-Key: order_8841:group_2" \\
  -d amount=2000</pre><p>Keys are kept for at least 24 hours.</p></div></div>`;
M.termDrawer = (
  h = 190,
) => `<div class="tm-d" style="height:${h}px"><div class="tm-t"><span class="bw-tab on">${i4('terminal', 's')}<span class="tr">atlas-web</span>${i4('x', 'xs fa')}</span><span class="bw-tab">${i4('terminal', 's')}<span class="tr">Tess · cursor</span></span><span class="a-ib">${i4('plus')}</span><span class="grow"></span><span class="a-ib">${i4('chevron-down')}</span></div><div class="tm-b"><span class="ok">➜</span>  <span style="color:var(--c1)">atlas-web</span> <span class="fa">git:(</span><span style="color:var(--att)">fix/retry-keys</span><span class="fa">)</span> pnpm test payments
 <span class="ok">✓</span> retry-worker.spec.ts (9)
 <span class="ok">✓</span> payment-attempts.repo.spec.ts (4)
 Test Files  2 passed (2)   Tests  13 passed (13)   Duration  1.84s
<span class="ok">➜</span>  <span style="color:var(--c1)">atlas-web</span> <span class="fa">git:(</span><span style="color:var(--att)">fix/retry-keys</span><span class="fa">)</span> <span style="display:inline-block;width:7px;height:14px;background:var(--tx);vertical-align:-2px"></span></div></div>`;
M.desk4b = (pal, th) =>
  `<div class="mk desk" data-dir="a" data-pal="${pal}" data-th="${th}" role="img" aria-label="Десктоп: тред, браузер справа и терминал снизу; список чатов свёрнут">${M.titleBar}<div class="a-body">${M.rail}<div class="colw" style="border-radius:10px 0 0 0;overflow:hidden"><div class="roww"><div class="a-main nar" style="flex:none;width:560px">${hdNar({ on: 'browser', toggle: true })}<div class="a-scroll"><div class="a-col">${M.flow4().split('<div class="a-team">')[0]}<div class="a-live"><span class="spin"></span><span class="shim tr">Tess is reading docs.stripe.com</span><span class="fa num nw">12s</span></div></div></div>${M.dock4}</div>${M.browserPane().replace('<div class="bw" ', '<div class="bw" style="flex:1" ').replace('<div class="bw" style="flex:1" >', '<div class="bw" style="flex:1">')}</div>${M.termDrawer(190)}</div></div></div>`;
M.tab4 = (pal, th) =>
  `<div class="mk tab" data-dir="a" data-pal="${pal}" data-th="${th}" role="img" aria-label="Планшет: инспектор поверх треда, вкладка Progress"><div class="tab-sb"><span>9:41</span><span class="row" style="gap:5px">${i4('wifi', 's')}${i4('battery-full')}</span></div><div class="a-body">${M.rail}<div class="a-main" style="border-radius:12px 0 0 0">${hdNar({ on: 'ins', toggle: true })}<div class="a-scroll"><div class="a-col">${M.flow4()}</div></div>${M.dock4}</div></div><div class="scrim" style="top:26px;left:64px"></div>${M.ins('Progress', 'over')}</div>`;
M.phone4 = (
  pal,
  th,
  tab,
) => `<div class="mk phone" data-dir="a" data-pal="${pal}" data-th="${th}" role="img" aria-label="Телефон: ${tab === 'Agents' ? 'агенты треда' : 'прогресс треда'}">${M.statusBar}
<div class="ap-nh"><span class="ap-ib">${i4('chevron-left', 'l')}</span><div class="grow"><div class="t tr">Checkout: retry failed payments</div></div></div>
<div class="ap-seg">${['Agents', 'Progress', 'Changes', 'Context', 'Notes'].map((t) => `<span class="ins-tab ${t === tab ? 'on' : ''}">${t}</span>`).join('')}</div>
<div class="ap-pg">${M['tab' + tab]()}</div>${M.homeBar}</div>`;
M.tabAgentsSolo =
  () => `<div><div class="ins-h">Agent</div>${M.agCard('d', 'claude', '', 'default model · Work profile', '<span class="spin"></span><span class="tr">editing src/auth/redirect.ts</span><span class="fa num" style="margin-left:auto">1m 12s</span>', [16, '32k / 200k'], '5 tools · $0.42 · 1 turn')}</div>
<div><div class="ins-h">Sub-agents <span class="n">4 · 1 running</span></div><div class="irow">${i4('bot', 's')}<span class="tr">Audit the token usage</span><span class="r"><span class="spin"></span><span class="num">1m</span></span></div><div class="irow">${i4('bot', 's')}<span class="tr">Trace the shell fold</span><span class="r ok">${i4('check', 'xs')}<span class="num">38s</span></span></div><div class="fa" style="font-size:12px;padding:6px 2px 0">Show 2 more</div></div>
<div><div class="ins-h">MCP servers <span class="n">3 on · 1 off</span><span class="lnk">Manage</span></div><div class="irow">${i4('plug', 's')}<span>geniro</span><span class="r">62 tools</span></div><div class="irow">${i4('plug', 's')}<span>linear</span><span class="r">24 tools</span></div></div>
<div><div class="ins-h">Processes <span class="n">2 · 640 MB</span></div><div class="irow">${i4('cpu', 's')}<span class="p tr">claude</span><span class="r num">pid 4402 · 512 MB</span></div><div class="irow">${i4('terminal', 's')}<span class="p tr">pnpm dev</span><span class="r num">128 MB</span></div></div>`;
M.phoneActions4 = (
  pal,
  th,
) => `<div class="mk phone" data-dir="a" data-pal="${pal}" data-th="${th}" role="img" aria-label="Телефон: действия треда">${M.statusBar}
<div class="ap-th"><span class="ap-ib">${i4('chevron-left', 'l')}</span><div class="grow"><div class="t tr">Checkout: retry failed payments</div><div class="s"><span class="spin"></span><span class="tr num">Running · 2h 14m · ≈ $18.40</span></div></div></div>
<div class="ap-body"><div class="a-user"><div class="a-bub">Retries for failed card payments double-charge some customers. Find the cause and fix it.</div></div></div>
<div class="ap-dim"></div><div class="ap-sheet"><i class="ap-grab"></i>
${[
  ['users-round', 'Agents', '2 working'],
  ['target', 'Progress', '5 of 8 goals'],
  ['file-diff', 'Changes', '3 files'],
  ['gauge', 'Context', '156k / 1M'],
  ['notebook-pen', 'Notes', '12'],
  ['search', 'Search this conversation', ''],
  ['chart-gantt', 'Where the run went', ''],
  ['scan-search', 'Analyze thread…', ''],
  ['archive', 'Archive', ''],
]
  .map(
    ([i, l, v]) =>
      `<div class="ap-sr">${i4(i)}<span>${l}</span><span class="v"><span class="tr">${v}</span>${i4('chevron-right', 's')}</span></div>`,
  )
  .join('')}
${M.homeBar}</div></div>`;
M.specs4 = (pal, th) =>
  s4src(pal, th)
    .split(
      `<span class="grow"></span><span class="a-ib">${i4('x')}</span></div><div class="ins-b">`,
    )
    .join('<span class="grow"></span></div><div class="ins-b">');
M.page4 = (
  pal = 'ink',
  th = 'dark',
) => `<!doctype html><html lang="ru"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>Редизайн Geniro — шаг 4</title>
<link href="https://fonts.googleapis.com/css2?family=Inter:wght@400;500;600;700&family=JetBrains+Mono:wght@400;500&display=swap" rel="stylesheet">
<script src="https://cdn.jsdelivr.net/npm/lucide@1.52.0/dist/umd/lucide.min.js"></script>
<style>${M.cssPage1}${M.cssBase}${M.cssALayout}${M.cssPal}${M.css1}${M.cssV}${M.css2}${M.css3}${M.css4}
.shots4{display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:12px;align-items:start}
@container (max-width:760px){.shots4{grid-template-columns:minmax(0,1fr) minmax(0,1fr)}}
.shots4 figure{margin:0}.shots4 img{width:100%;height:auto;display:block;border-radius:8px;border:1px solid var(--pg-bd)}.shots4 figcaption{font-size:12px;color:var(--pg-mu);margin-top:5px}
.two{display:grid;grid-template-columns:minmax(0,1fr);gap:26px;margin-top:8px}
.rule{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:14px 28px;margin-top:14px}
@container (max-width:800px){.rule{grid-template-columns:minmax(0,1fr)}}
.rule h3{margin:0 0 3px}.rule p{color:var(--pg-mu);font-size:14px}
</style></head><body><div class="pg">
<div class="eyebrow">Редизайн Geniro · шаг 4 из 13</div>
<h1>Chats: панели и окна треда</h1>
<p class="lead">Сейчас дополнительные экраны треда живут в пяти разных местах: панель агентов справа, окна Progress, Notes, Search, Processes и «Where the run went», всплывающие списки задач и pull requests, браузер и терминал. Откройте панель, браузер и терминал вместе — и треду остаётся около 230px. Ниже — как собрать это в одну систему.</p>
<div class="bar"><div class="seg" role="group" aria-label="Тема макета"><button type="button" data-setth="dark" aria-pressed="true">Тёмная</button><button type="button" data-setth="light" aria-pressed="false">Светлая</button></div></div>
<div class="two">
${figw(1280, 800, M.desk4a(pal, th), 'Десктоп 1280 × 800: инспектор справа, вкладка Agents. Шапка узкого треда оставляет главное, остальное уходит в меню.')}
${figw(1280, 800, M.desk4b(pal, th), 'Десктоп: браузер справа, терминал снизу. Список чатов свернулся сам, тред сохранил 560px.')}
</div>
<div class="stage2" style="grid-template-columns:minmax(0,1.62fr) repeat(2,minmax(0,1fr))">
${figw(834, 1112, M.tab4(pal, th), 'Планшет: инспектор выезжает поверх треда, вкладка Progress', 'tabf')}
${figw(390, 844, M.phone4(pal, th, 'Agents'), 'Телефон · Agents: те же вкладки отдельной страницей')}
${figw(390, 844, M.phoneActions4(pal, th), 'Телефон · лист действий. Браузера и терминала на телефоне нет — как и сейчас.')}
</div>

<section><h2>Три правила</h2>
<div class="rule">
<div><h3>Один инспектор</h3><p>Agents, Progress, Changes, Context и Notes — вкладки одной панели справа. Аватары в шапке открывают Agents, значок изменений — Changes, значок панели — последнюю открытую вкладку.</p></div>
<div><h3>Тред не сжимается</h3><p>Колонке треда всегда остаётся не меньше 560px. Когда места не хватает, сначала сворачивается список чатов, затем новая боковая область заменяет прежнюю. На планшете инспектор выезжает поверх.</p></div>
<div><h3>Большое — на весь экран</h3><p>«Куда ушло время», ревью изменений и страница агента открываются отдельным экраном с одной шапкой. Поиск — строка в шапке треда, а не окно.</p></div>
</div></section>

<section><h2>Все элементы и состояния</h2><p class="lead">Каждый фрагмент — в натуральную величину.</p>
${M.specs4(pal, th)}</section>

<section><h2>Решения этого шага</h2><p class="lead" style="margin-bottom:16px">Когда закончите — нажмите «Шаг 4 принят» в чате или напишите, что поправить.</p>
<div class="qs"><div>
<fieldset class="q"><legend>1. Дополнительные экраны треда</legend>${optw('inspector', 'tabs', 'Один инспектор с пятью вкладками', 'Agents, Progress, Changes, Context, Notes.', true)}${optw('inspector', 'separate', 'Оставить панель агентов и отдельные окна', 'Как сейчас.')}</fieldset>
<fieldset class="q"><legend>2. Когда панелям не хватает места</legend>${optw('pane-rule', 'protect', 'Тред держит 560px: список сворачивается, новая область заменяет прежнюю', '', true)}${optw('pane-rule', 'squeeze', 'Всё открытое остаётся, тред сжимается', 'Как сейчас.')}</fieldset>
<fieldset class="q"><legend>3. Поиск по треду</legend>${optw('thread-search', 'bar', 'Строка в шапке треда и список под ней', '', true)}${optw('thread-search', 'dialog', 'Отдельное окно', 'Как сейчас.')}</fieldset>
</div><div>
<fieldset class="q"><legend>4. Настройка анализа треда</legend>${optw('analyze-setup', 'chip', 'Одна строка «от чьего имени» и поле «на что смотреть»', '', true)}${optw('analyze-setup', 'rows', 'Семь полей списком', 'Как сейчас.')}</fieldset>
<fieldset class="q"><legend>5. Процессы</legend>${optw('processes', 'agents-tab', 'Секция во вкладке Agents', 'Рядом с теми, кто их запустил.', true)}${optw('processes', 'dialog', 'Отдельное окно', 'Как сейчас.')}</fieldset>
<fieldset class="q"><legend>6. Что поправить на этом экране</legend><textarea data-geniro-answer="notes" aria-label="Комментарии к шагу 4" placeholder="Какой панели не хватает, что должно быть видно всегда…"></textarea></fieldset>
</div></div></section>

<section><h2>Как сейчас</h2><p class="lead" style="margin-bottom:16px">Снимки со стенда на свежем main.</p>
<div class="shots4"><figure><img src="${SP}/s4/d-terminal.png" alt="Сейчас: панель агентов, браузер и терминал открыты вместе"><figcaption>Панель, браузер и терминал вместе: треду осталось 230px</figcaption></figure><figure><img src="${SP}/s4/d-timeline.png" alt="Сейчас: окно Progress"><figcaption>Progress и таймлайн — окно</figcaption></figure><figure><img src="${SP}/s4/d-waterfall2.png" alt="Сейчас: Where the run went"><figcaption>«Where the run went» — окно поверх</figcaption></figure><figure><img src="${SP}/s4/d-analyze.png" alt="Сейчас: Analyze thread"><figcaption>Analyze thread: семь полей</figcaption></figure></div></section>

<section><h2>Дальше</h2><p class="lead">Шаг 5 — Command center: холст тредов, менеджер, «Needs you», таймлайн.</p></section>
</div><script>${M.script1}</script></body></html>`;
M.css5 =
  '\n.cc-hd{height:46px;display:flex;align-items:center;gap:10px;padding:0 12px 0 20px;border-bottom:1px solid var(--line);flex:none;background:var(--bg2)}\n.cc-hd .t{font-size:14px;font-weight:600;white-space:nowrap}\n.cc-lg{display:inline-flex;align-items:center;gap:6px;font-size:12px;color:var(--tx2);white-space:nowrap}\n.cc-lg i{width:7px;height:7px;border-radius:50%;display:block}\n.cc-lg b{color:var(--tx);font-weight:500}\n.cc-need{display:inline-flex;align-items:center;gap:6px;height:28px;padding:0 10px;border-radius:8px;background:var(--att-soft);color:var(--att);font-size:12.5px;font-weight:500;white-space:nowrap;flex:none}\n.cc-need .n{background:var(--att);color:var(--att-ink);border-radius:8px;min-width:16px;height:16px;font:700 10.5px/16px var(--sans);text-align:center;padding:0 4px}\n.cc-cv{position:relative;flex:1;min-height:0;overflow:hidden;background-color:var(--bg2);background-image:radial-gradient(circle,var(--line) 1px,transparent 1.3px);background-size:20px 20px}\n.cc-wr{position:absolute;inset:0;width:100%;height:100%;pointer-events:none}\n.cc-wr path{fill:none;stroke:var(--tx3);stroke-width:1;opacity:.7}\n.cc-mgr{position:absolute;background:var(--bg3);border-radius:12px;box-shadow:0 0 0 1px var(--line),0 4px 14px rgba(0,0,0,.18);padding:10px 14px;display:flex;align-items:center;gap:12px}\n.cc-mi{width:34px;height:34px;border-radius:10px;background:var(--att-soft);color:var(--att);display:grid;place-items:center;flex:none}\n.cc-blk{position:absolute;background:var(--bg1);border-radius:14px;box-shadow:inset 0 2px 0 var(--pc,var(--tx3)),0 0 0 1px var(--line);padding:0 12px 12px}\n.cc-bh{display:flex;align-items:center;gap:8px;height:38px;font-size:12.5px;font-weight:600;min-width:0}\n.cc-bh .n{font-weight:400;color:var(--tx3);white-space:nowrap}\n.cc-grid{display:grid;gap:10px;align-items:start}\n.cc-c{background:var(--bg3);border-radius:10px;padding:10px 12px;min-width:0;position:relative}\n.cc-c.blk{background:color-mix(in srgb,var(--bad) 10%,var(--bg3))}\n.cc-c.ask{box-shadow:inset 2px 0 0 var(--att)}\n.cc-c.dim{opacity:.55}\n.cc-c.hov{box-shadow:0 0 0 1px var(--tx3)}\n.cc-tr{display:flex;gap:8px;align-items:flex-start}\n.cc-tr .a-st{margin-top:3px}\n.cc-t{font-size:13px;font-weight:500;line-height:1.35;display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical;overflow:hidden;min-width:0}\n.cc-ch{display:flex;gap:5px;flex-wrap:wrap;margin-top:7px;align-items:center}\n.sc{font-size:11px;font-weight:500;border-radius:4px;padding:0 6px;line-height:18px;background:var(--bg4);color:var(--tx2);white-space:nowrap;display:inline-flex;align-items:center;gap:4px}\n.sc.bad{background:var(--bad-soft);color:var(--bad)}\n.sc.att{background:var(--att-soft);color:var(--att)}\n.sc.ok{color:var(--ok)}\n.cc-p{font-size:12px;line-height:1.45;color:var(--tx2);margin-top:7px;display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical;overflow:hidden}\n.cc-f{display:flex;align-items:center;gap:8px;margin-top:8px;font-size:11.5px;color:var(--tx3);min-height:24px}\n.cc-f .acts{display:flex;gap:8px;color:var(--tx2);margin-left:auto}\n.cc-more{font-size:12px;color:var(--tx3);padding:8px 4px 0}\n.cc-slot{border-radius:10px;border:1.5px dashed var(--tx3);min-height:96px;opacity:.6}\n.cc-fab{position:absolute;right:16px;bottom:16px;display:flex;align-items:center;gap:8px}\n.cc-chat{width:44px;height:44px;border-radius:14px;background:var(--ac);color:var(--ac-ink);display:grid;place-items:center;position:relative;box-shadow:0 8px 22px rgba(0,0,0,.3)}\n.cc-chat .n{position:absolute;top:-5px;right:-5px;background:var(--att);color:var(--att-ink);border-radius:8px;min-width:16px;height:16px;font:700 10.5px/16px var(--sans);text-align:center;padding:0 4px;box-shadow:0 0 0 2px var(--bg2)}\n.cc-wt{height:44px;border-radius:14px;background:var(--bg3);box-shadow:0 0 0 1px var(--line),0 8px 22px rgba(0,0,0,.25);display:flex;align-items:center;gap:8px;padding:0 12px 0 10px;font-size:12.5px}\n.cc-zoom{position:absolute;right:16px;bottom:72px;background:var(--bg3);border-radius:10px;box-shadow:0 0 0 1px var(--line);display:flex;flex-direction:column;padding:3px}\n.fw{position:absolute;background:var(--bg2);border-radius:14px;box-shadow:0 0 0 1px var(--line),0 24px 60px rgba(0,0,0,.45);display:flex;flex-direction:column;overflow:hidden}\n.fw-h{height:40px;display:flex;align-items:center;gap:8px;padding:0 6px 0 14px;border-bottom:1px solid var(--line);flex:none;font-size:13px}\n.fw-b{flex:1;min-height:0;overflow:hidden;padding:12px 14px 0;display:flex;flex-direction:column;gap:10px}\n.fw-b>*{flex:none}\n.fw-d{flex:none;padding:8px 12px 12px}\n.th-h{display:flex;gap:8px;align-items:flex-start;padding:10px 12px 8px}\n.gl{position:absolute;background:var(--bg2);border-radius:16px;box-shadow:0 0 0 1px var(--line),0 30px 80px rgba(0,0,0,.5);display:flex;flex-direction:column;overflow:hidden;z-index:4}\n.gl-h{height:46px;display:flex;align-items:center;gap:10px;padding:0 8px 0 18px;border-bottom:1px solid var(--line);flex:none}\n.gl-tr{flex:1;min-height:0;display:flex;gap:16px;align-items:flex-start;justify-content:center;padding:20px 0;overflow:hidden}\n.gl-c{flex:none}\n.gl-c.side{opacity:.35}\n.gl-nav{display:flex;justify-content:center;gap:8px;padding:0 0 16px;flex:none}\n.gl-nb{width:32px;height:32px;border-radius:9px;background:var(--bg3);display:grid;place-items:center;color:var(--tx)}\n.tl-r{display:flex;gap:10px;padding:8px 2px;font-size:12.5px;min-width:0}\n.tl-r+.tl-r{box-shadow:inset 0 1px 0 var(--line)}\n.tl-r .tm{color:var(--tx3);font-size:11.5px;width:38px;flex:none;padding-top:1px;font-variant-numeric:tabular-nums}\n.tl-r .ic{color:var(--tx3);margin-top:1px}\n.tl-r .w{color:var(--tx2)}\n.tl-r>div{min-width:0}\n.ap-cc{flex:1;min-height:0;overflow:hidden;padding:4px 12px 0;display:flex;flex-direction:column;gap:10px;background-color:var(--bg2);background-image:radial-gradient(circle,var(--line) 1px,transparent 1.3px);background-size:20px 20px}\n.ap-cc>*{flex:none}\n.ap-cc .cc-blk,.ap-cc .cc-mgr{position:relative}\n.ap-cc .cc-t{font-size:15px}.ap-cc .cc-p{font-size:13.5px}.ap-cc .sc{font-size:12px;line-height:20px}.ap-cc .cc-f{font-size:12.5px}.ap-cc .cc-bh{font-size:14px;height:42px}\n.toast{display:flex;align-items:center;gap:10px;background:var(--bg4);border-radius:10px;padding:8px 8px 8px 14px;font-size:12.5px;box-shadow:0 10px 30px rgba(0,0,0,.35)}\n';
M.ccCard = (o) => {
  const glyph =
    {
      blk: i5('circle-x', 's bad'),
      ask: i5('message-circle-question', 's att'),
      run: '<span class="spin"></span>',
      wait: i5('pause', 's fa'),
      quiet: i5('circle', 's fa'),
      done: i5('check', 's ok'),
    }[o.s] || i5('circle', 's fa');
  const chip = {
    blk: '<span class="sc bad">Failed</span>',
    ask: '<span class="sc att">Question for you</span>',
    run: '<span class="sc" style="color:var(--tx)">Working</span>',
    wait: '<span class="sc">Awaiting reply</span>',
    quiet: '<span class="sc">Idle</span>',
    done: '<span class="sc ok">Done</span>',
  }[o.s];
  const acts = `<span class="acts">${i5('message-square-text', 's')}${i5('archive', 's')}${i5('arrow-up-right', 's')}</span>`;
  return `<div class="cc-c ${o.s === 'blk' ? 'blk' : ''} ${o.s === 'ask' ? 'ask' : ''} ${o.dim ? 'dim' : ''} ${o.hov ? 'hov' : ''}"><div class="cc-tr"><span class="a-st">${glyph}</span><span class="cc-t">${o.t}</span></div><div class="cc-ch">${chip}<span class="sc">${o.who}</span>${o.pr ? `<span class="sc">${i5('git-pull-request', 'xs')}${o.pr}</span>` : ''}${o.key ? `<span class="sc">${i5('square-kanban', 'xs')}${o.key}</span>` : ''}</div><div class="cc-p">${o.p}</div><div class="cc-f"><span class="num">${o.time}</span>${o.s === 'ask' ? `<span class="grow"></span>${B5('Answer', 'p', '', '" style="height:24px;padding:0 10px')}` : o.s === 'done' ? `<span class="grow"></span>${B5('Archive', 's', '', '" style="height:24px;padding:0 9px')}` : o.hov || o.touch ? acts : ''}</div></div>`;
};
M.CC = {
  'a1': {
    's': 'run',
    't': 'Checkout: retry failed payments',
    'who': 'Dev Team',
    'pr': '#482',
    'key': 'ATL-41',
    'p': 'Mira is waiting for Tess — the regression test is running.',
    'time': '2h 14m',
  },
  'a2': {
    's': 'ask',
    't': 'Fix the login redirect loop',
    'who': 'claude',
    'p': 'Asks: Which fix should the login redirect take?',
    'time': '6m',
  },
  'a3': {
    's': 'done',
    't': 'Refactor the crawler queue',
    'who': 'Dev Team',
    'pr': '#479',
    'p': 'Merged. Queue workers now back off with jitter.',
    'time': '3h',
  },
  'a4': {
    's': 'quiet',
    't': 'Audit token usage per team',
    'who': 'claude',
    'p': 'Report saved to the knowledge store.',
    'time': '1d',
    'dim': true,
  },
  'g1': {
    's': 'run',
    't': 'Migrate billing webhooks to v2',
    'who': 'codex',
    'key': 'GEN-363',
    'p': 'Running the test suite after porting the handlers.',
    'time': '12m',
  },
  'g2': {
    's': 'blk',
    't': 'Flaky e2e on Safari',
    'who': 'cursor',
    'p': 'Run interrupted — the CLI exited with code 1.',
    'time': '1h',
  },
  'g3': {
    's': 'wait',
    't': 'Seed data for the demo stand',
    'who': 'codex',
    'p': 'The manager asked for the fixture list; waiting for its reply.',
    'time': '4m',
  },
  'n1': {
    's': 'quiet',
    't': 'Draft release notes 4.12',
    'who': 'claude',
    'p': 'Notes are ready for review.',
    'time': '20m',
  },
  'n2': {
    's': 'quiet',
    't': 'Compare retry strategies',
    'who': 'claude',
    'p': 'Stopped by you.',
    'time': '2d',
    'dim': true,
  },
};
M.ccBlock = (name, color, count, cards, cols, style, extra = '') =>
  `<div class="cc-blk" style="--pc:${color};${style}"><div class="cc-bh"><i class="l-gd" style="background:${color}"></i><span class="tr">${name}</span><span class="n">${count}</span></div><div class="cc-grid" style="grid-template-columns:repeat(${cols},minmax(0,1fr))">${cards}</div>${extra}</div>`;
M.ccHead = (o = {}) =>
  `<div class="cc-hd">${o.toggle ? '' : ''}<span class="t">Command center</span><span class="n-chip" style="color:var(--tx2)">All projects ${i5('chevron-down', 'xs fa')}</span>${o.narrow ? '' : `<span class="t-sep"></span><span class="cc-lg"><i style="background:var(--bad)"></i>Blocked <b class="num">1</b></span><span class="cc-lg"><i style="background:var(--att)"></i>Question <b class="num">1</b></span><span class="cc-lg"><i style="background:var(--run)"></i>Working <b class="num">3</b></span><span class="cc-lg"><i style="background:var(--tx3)"></i>Quiet <b class="num">4</b></span>`}<span class="grow"></span><span class="cc-need">${i5('message-circle-question', 's')}Needs you <span class="n num">3</span></span><span class="a-ib ${o.tl ? 'act' : ''}" style="width:auto;padding:0 8px;gap:6px;display:inline-flex;font-size:12.5px;color:var(--tx2)">${i5('history')}${o.narrow ? '' : 'Timeline'}</span></div>`;
M.ccMgr = (style, o = {}) =>
  `<div class="cc-mgr" style="${style}"><span class="cc-mi">${i5('radio-tower')}</span><div class="grow"><div class="row" style="gap:8px"><b style="font-size:13.5px">Manager</b>${o.work ? '<span class="sc" style="color:var(--tx)"><span class="spin" style="width:9px;height:9px"></span>Working</span>' : '<span class="sc">Idle</span>'}</div><div class="fa tr" style="font-size:12px;margin-top:1px">claude · ${o.work ? 'reading 2 threads' : 'active 3m ago'} · 9 threads</div></div></div>`;
M.ccFab = (o = {}) =>
  `<div class="cc-zoom"><span class="a-ib">${i5('plus')}</span><span class="a-ib">${i5('minus')}</span><span class="a-ib">${i5('maximize')}</span></div><div class="cc-fab"><div class="cc-wt"><span class="avs" style="--avs-ring:var(--bg3)">${a5('m', 'live')}${a5('t', 'live')}</span><span class="num">3 working</span></div><div class="cc-chat">${i5('message-square', 'l')}${o.notices ? `<span class="n num">${o.notices}</span>` : ''}</div></div>`;
M.desk5a = (pal, th) =>
  d5a(pal, th).replace(
    'left:478px;top:18px;width:260px',
    'left:458px;top:18px;width:300px',
  );
M.openCard = (
  w = 'auto',
) => `<div class="cc-c" style="grid-column:1/-1;padding:0;box-shadow:0 0 0 1px var(--tx3)"><div class="th-h"><span class="a-st" style="margin-top:3px"><span class="spin"></span></span><div class="grow"><div class="cc-t" style="-webkit-line-clamp:1">Checkout: retry failed payments</div><div class="cc-ch" style="margin-top:5px"><span class="sc" style="color:var(--tx)">Working</span><span class="sc">Dev Team</span><span class="sc">${i5('git-pull-request', 'xs')}#482</span></div></div><span class="q-ib">${i5('chevron-up', 's')}</span><span class="q-ib">${i5('archive', 's')}</span><span class="q-ib">${i5('arrow-up-right', 's')}</span></div>
<div style="border-top:1px solid var(--line);padding:12px 12px 0;display:flex;flex-direction:column;gap:10px">
<div class="a-line">${i5('chevron-right', 's')}<span class="tr">Read 2 files, searched code, ran 1 command</span></div>
<div class="a-prose" style="font-size:13.5px"><div class="a-who">${a5('m')}<b>Mira</b><span>Manager</span></div>Kenji fixes the key derivation, Tess writes the regression test.</div>
<div class="a-team" style="background:var(--bg2)"><div class="a-call" style="padding:8px 10px"><div class="a-call-av">${a5('m')}${i5('arrow-right', 'xs')}${a5('t')}</div><div class="grow"><div class="a-ct tr">Regression test for the double charge</div><div class="a-cs tr">Tess — running the payment suite…</div></div><span class="a-state num"><span class="spin"></span>48s</span></div></div>
<div class="a-live"><span class="spin"></span><span class="shim tr">Mira is waiting for Tess</span><span class="fa num nw">48s</span></div></div>
<div style="padding:10px 12px 12px;position:relative"><div class="c-one" style="background:var(--bg2)">${i5('paperclip', 'mu')}<span class="grow tr" style="margin-left:6px">Write to this thread…</span><span class="c-stop">${i5('square', 'xs')}</span></div><span style="position:absolute;right:3px;bottom:3px;color:var(--tx3)">${i5('grip', 'xs')}</span></div></div>`;
M.mgrWindow = (
  style,
  o = {},
) => `<div class="fw" style="${style}"><div class="fw-h">${i5('radio-tower', 's att')}<b>Manager</b><span class="sc">Idle</span><span class="grow"></span><span class="a-ib">${i5('minus')}</span><span class="a-ib">${i5('maximize-2')}</span><span class="a-ib">${i5('x')}</span></div>
<div class="fw-b"><div class="a-user"><div class="a-bub" style="font-size:13.5px">What needs me right now?</div></div>
<div class="a-prose" style="font-size:13.5px">One thread is waiting for your answer, one failed. The rest are working or quiet.</div>
<div class="ev">${i5('circle-x', 's bad')}<span class="tr"><b>Flaky e2e on Safari</b> failed — the CLI exited with code 1</span><span class="btn g" style="height:22px">Open</span></div>
<div class="k need"><div class="k-h">${i5('message-circle-question', 's')}<span class="t tr">Fix the login redirect loop</span><span class="m">asks</span><span class="x"><span class="btn g" style="height:22px;padding:0 4px">Open chat</span></span></div><div class="k-q" style="font-size:13.5px">Which fix should the login redirect take?</div><div class="k-b" style="padding-bottom:8px">${M.optRow('Clear the stale session', 'The smaller change.')}${M.optRow('Follow the return address', 'Keeps the session.')}</div><div class="k-f">${B5('Next question', 'p', '', 'off')}<span class="fa" style="font-size:12px">${i5('chevron-right', 'xs')}</span><span class="fa" style="font-size:12px;margin-left:-4px">Show a few messages</span><span class="grow"></span>${B5('Decline', 'g')}</div></div></div>
<div class="fw-d"><div class="c-one">${i5('paperclip', 'mu')}<span class="grow tr" style="margin-left:6px">What should your threads do?</span><span class="n-chip" style="color:var(--tx)">${i5('bot', 's')}claude ${i5('chevron-down', 'xs fa')}</span><span class="n-send off" style="margin-left:2px">${i5('arrow-up')}</span></div></div></div>`;
M.desk5b = (pal, th) =>
  d5b(pal, th)
    .replace(
      'left:478px;top:18px;width:260px',
      'left:458px;top:18px;width:300px',
    )
    .replace(
      /<span class="sc" style="color:var\(--tx\)"><span class="spin" style="width:9px;height:9px"><\/span>Working<\/span><\/div><div class="fa tr" style="font-size:12px;margin-top:1px">claude · reading 2 threads · 9 threads/,
      '<span class="sc">Idle</span></div><div class="fa tr" style="font-size:12px;margin-top:1px">claude · active 3m ago · 9 threads',
    );
M.galCard = (kind) =>
  kind === 'q'
    ? `<div class="k need" style="width:440px"><div class="k-h">${i5('message-circle-question', 's')}<span class="t tr">Fix the login redirect loop</span><span class="m">claude asks · 2 questions</span><span class="x"><span class="btn g" style="height:22px;padding:0 4px">Go to thread</span></span></div><div class="k-tabs"><span class="k-tab on">Fix</span><span class="k-tab">Scope</span></div><div class="k-q">Which fix should the login redirect take?</div><div class="k-b" style="padding-bottom:8px">${M.optRow('Clear the stale session', 'Sign the user out first, then send them to the sign-in page. The smaller change.', true)}${M.optRow('Follow the return address', 'Keep the session and send the user back to the page they asked for.')}<div class="k-in" style="margin-top:6px">Or type your own answer…</div></div><div class="k-f">${B5('Next question', 'p')}<span class="fa" style="font-size:12px">1 of 2 answered</span><span class="grow"></span>${B5('Decline', 'g')}</div></div>`
    : kind === 'fail'
      ? `<div class="k" style="width:440px"><div class="k-h">${i5('circle-x', 's bad')}<span class="t tr">Flaky e2e on Safari</span><span class="m">failed · 1h</span></div><div class="k-sub">Run interrupted — the CLI exited with code 1. The conversation is kept.</div><div class="k-f">${B5('Retry', 'p')}${B5('Open chat', 's')}<span class="grow"></span>${B5('Archive', 'g')}</div></div>`
      : `<div class="k" style="width:440px"><div class="k-h">${i5('check', 's ok')}<span class="t tr">Refactor the crawler queue</span><span class="m">finished · 3h</span></div><div class="k-sub">Merged. Queue workers now back off with jitter. Pull request #479.</div><div class="k-f">${B5('Archive', 'p')}${B5('Open chat', 's')}</div></div>`;
M.gallery = (style, o = {}) =>
  `<div class="gl" style="${style}"><div class="gl-h"><b style="font-size:14px">Needs you</b><span class="fa num" style="font-size:12.5px">2 of 3</span><span class="fa" style="font-size:12.5px">· 1 question · 1 failed · 1 finished</span><span class="grow"></span><span class="a-ib">${i5('x')}</span></div><div class="gl-tr"><div class="gl-c side">${M.galCard('fail')}</div><div class="gl-c">${M.galCard('q')}</div><div class="gl-c side">${M.galCard('done')}</div></div><div class="gl-nav"><span class="gl-nb">${i5('chevron-left')}</span><span class="gl-nb">${i5('chevron-right')}</span></div></div>`;
M.tab5 = (
  pal,
  th,
) => `<div class="mk tab" data-dir="a" data-pal="${pal}" data-th="${th}" role="img" aria-label="Command center, планшет: галерея Needs you поверх холста"><div class="tab-sb"><span>9:41</span><span class="row" style="gap:5px">${i5('wifi', 's')}${i5('battery-full')}</span></div><div class="a-body">${M.rail.replace('<div class="a-ni on">', '<div class="a-ni">').replace('<div class="a-ni ">' + i5('radio-tower'), '<div class="a-ni on">' + i5('radio-tower'))}<div class="a-main" style="border-radius:12px 0 0 0;overflow:hidden">${M.ccHead({ narrow: true })}
<div class="cc-cv">${wires(['M385 78 V104', 'M292 104 H500', 'M292 104 V126'])}
${M.ccMgr('left:255px;top:18px;width:260px')}
${M.ccBlock('Atlas', PC.atlas, '4 threads · 1 working', cards(['a2', 'a1', 'a3', 'a4']), 2, 'left:24px;top:126px;width:536px')}
${M.ccBlock('Geniro app', PC.geniro, '3 threads · 1 working', cards(['g2', 'g1']), 1, 'left:24px;top:446px;width:276px')}
${M.ccBlock('No project', PC.none, '2 threads', cards(['n1', 'n2']), 1, 'left:316px;top:446px;width:276px')}
</div></div></div><div class="scrim" style="top:26px"></div>${M.gallery('left:64px;right:40px;top:150px;height:600px')}</div>`;
M.phone5a = (
  pal,
  th,
) => `<div class="mk phone" data-dir="a" data-pal="${pal}" data-th="${th}" role="img" aria-label="Command center, телефон: проекты и треды одной колонкой">${M.statusBar}
<div class="ap-h"><span class="ttl grow" style="font-size:20px">Command center</span><span class="cc-need" style="height:32px;border-radius:16px">${i5('message-circle-question', 's')}<span class="n num">3</span></span><span class="ap-ib">${i5('history', 'l')}</span></div>
<div class="ap-qf"><span class="l-q on">All projects ${i5('chevron-down', 'xs')}</span><span class="cc-lg"><i style="background:var(--bad)"></i><b class="num">1</b></span><span class="cc-lg"><i style="background:var(--att)"></i><b class="num">1</b></span><span class="cc-lg"><i style="background:var(--run)"></i><b class="num">3</b></span><span class="cc-lg"><i style="background:var(--tx3)"></i><b class="num">4</b></span></div>
<div class="ap-cc">${M.ccMgr('', {})}
${M.ccBlock('Atlas', PC.atlas, '4 threads · 1 working', cards(['a2', 'a1'], { touch: true }), 1, '')}
${M.ccBlock('Geniro app', PC.geniro, '3 threads · 1 working', cards(['g2'], { touch: true }), 1, '')}</div>
<div style="position:absolute;right:14px;bottom:96px;z-index:2"><div class="cc-chat">${i5('message-square', 'l')}<span class="n num">1</span></div></div>
<div class="ap-tabs">${[
  ['message-square', 'Chats', 3],
  ['radio-tower', 'Command', 0],
  ['square-kanban', 'Tasks', 0],
  ['users-round', 'Teams', 0],
  ['ellipsis', 'More', 0],
]
  .map(
    ([i, l, n], x) =>
      `<div class="ap-tab ${x === 1 ? 'on' : ''}">${i5(i)}<span>${l}</span>${n ? `<span class="a-badge">${n}</span>` : ''}</div>`,
  )
  .join('')}</div><div style="background:var(--bg1)">${M.homeBar}</div></div>`;
M.phone5b = (
  pal,
  th,
) => `<div class="mk phone" data-dir="a" data-pal="${pal}" data-th="${th}" role="img" aria-label="Command center, телефон: чат менеджера на весь экран">${M.statusBar}
<div class="ap-th"><span class="ap-ib">${i5('x', 'l')}</span><div class="grow"><div class="t tr">Manager</div><div class="s"><span class="tr">claude · idle · 9 threads</span></div></div><span class="ap-ib">${i5('ellipsis', 'l')}</span></div>
<div class="ap-body"><div class="a-user"><div class="a-bub">What needs me right now?</div></div>
<div class="a-prose">One thread is waiting for your answer, one failed. The rest are working or quiet.</div>
<div class="ev" style="font-size:14px">${i5('circle-x', 's bad')}<span class="tr"><b>Flaky e2e on Safari</b> failed</span><span class="btn g" style="height:26px">Open</span></div></div>
<div class="ap-kdock"><div class="k dock"><div class="k-h">${i5('message-circle-question', 's')}<span class="t tr">Fix the login redirect loop</span><span class="x"><span class="btn g" style="height:24px;padding:0 4px">Open chat</span></span></div><div class="k-q">Which fix should the login redirect take?</div><div class="k-b" style="padding-bottom:8px">${M.optRow('Clear the stale session', 'The smaller change.', true)}${M.optRow('Follow the return address', 'Keeps the session.')}</div><div class="k-f">${B5('Next question', 'p')}<span class="fa" style="font-size:12.5px">1 of 2</span><span class="grow"></span>${B5('Decline', 'g')}</div></div></div>
<div class="ap-one">${i5('paperclip', 'l mu')}<span class="grow tr">What should your threads do?</span><span class="n-send off">${i5('arrow-up')}</span></div>${M.homeBar}</div>`;
M.specs5 = (pal, th) => {
  const wrap = (w, c, body, cls = 'sp-pad') =>
    `<figure class="sp" style="flex-basis:${w}px"><div class="fit" data-w="${w}" style="max-width:${w}px"><div style="width:${w}px"><div class="mk sp-b ${cls}" data-dir="a" data-pal="${pal}" data-th="${th}">${body}</div></div></div><figcaption class="frame-cap">${c}</figcaption></figure>`;
  const g = [
    [
      'Карточка треда',
      [
        wrap(
          824,
          'Все состояния. Слева — тот же значок статуса, что в списке чатов; действия появляются при наведении, «Answer» и «Archive» видны всегда.',
          `<div class="cc-grid" style="grid-template-columns:repeat(3,minmax(0,1fr))">${M.ccCard(CC.g2)}${M.ccCard(CC.a2)}${M.ccCard(CC.a1)}${M.ccCard(CC.g3)}${M.ccCard(CC.n1)}${M.ccCard({ ...CC.a4 })}${M.ccCard(CC.a3)}${M.ccCard({ ...CC.g1, hov: true })}${M.ccCard({ s: 'quiet', t: 'A deliberately very long conversation title that has to give way before the figures do', who: 'claude', pr: '#14292', p: 'A preview that also runs long enough to be cut on its second line, so the card keeps one height.', time: '5d' })}</div><div class="row" style="margin-top:12px;gap:16px;align-items:stretch"><div class="cc-slot" style="width:260px"></div><div class="cc-more" style="padding-top:0;align-self:center">+ 4 more in this project</div></div>`,
        ),
      ],
    ],
    [
      'Менеджер, блок проекта и управление холстом',
      [
        wrap(
          300,
          'Узел менеджера: свободен и работает.',
          `<div style="display:flex;flex-direction:column;gap:10px">${M.ccMgr('position:relative')}${M.ccMgr('position:relative', { work: true })}</div>`,
        ),
        wrap(
          320,
          'Блок проекта: цвет проекта — точка в шапке и линия по верхнему краю вместо пунктирной рамки.',
          `<div style="position:relative;height:214px">${M.ccBlock('Atlas', PC.atlas, '4 threads · 1 working', M.ccCard(CC.a1), 1, 'left:0;top:0;width:280px', '<div class="cc-more">+ 3 more</div>')}</div>`,
        ),
        wrap(
          300,
          'Правый нижний угол: кто работает, чат менеджера со счётчиком, масштаб. Сброс — в том же меню.',
          `<div style="display:flex;flex-direction:column;gap:12px;align-items:flex-end"><div class="mn" style="width:200px">${`<div class="mn-i">${i5('plus', 's')}<span>Zoom in</span></div><div class="mn-i">${i5('minus', 's')}<span>Zoom out</span></div><div class="mn-i">${i5('maximize', 's')}<span>Fit the graph</span></div><div class="mn-sep"></div><div class="mn-i">${i5('rotate-ccw', 's')}<span>Reset zoom</span></div><div class="mn-i">${i5('layout-grid', 's')}<span>Reset layout</span></div>`}</div><div class="row"><div class="cc-wt"><span class="avs" style="--avs-ring:var(--bg3)">${a5('m', 'live')}${a5('t', 'live')}</span><span class="num">3 working</span></div><div class="cc-chat">${i5('message-square', 'l')}<span class="n num">1</span></div></div></div>`,
        ),
        wrap(
          420,
          'Тред ушёл с доски — подсказка с единственным выходом.',
          `<div class="toast">${i5('info', 's mu')}<span class="grow">“Spike: queue per tenant” is no longer on the board.</span>${B5('Open in Chats', 's')}</div>`,
        ),
      ],
    ],
    [
      'Шапка и фильтр проектов',
      [
        wrap(
          900,
          'Одна строка вместо двух: название, фильтр проектов, счётчики состояний, «Needs you», таймлайн.',
          `<div style="border-radius:10px;overflow:hidden;box-shadow:0 0 0 1px var(--line)">${M.ccHead().replace('border-bottom:1px solid var(--line)', '')}</div><div class="mn" style="width:240px;margin:8px 0 0 150px"><div class="mn-i on">${i5('layers', 's')}<span>All projects</span><span class="r">${i5('check', 's')}</span></div><div class="mn-i"><i class="l-gd" style="background:${PC.atlas}"></i><span>Atlas</span><span class="r num">4</span></div><div class="mn-i"><i class="l-gd" style="background:${PC.geniro}"></i><span>Geniro app</span><span class="r num">3</span></div><div class="mn-i"><i class="l-gd" style="background:var(--tx3)"></i><span>No project</span><span class="r num">2</span></div></div>`,
        ),
      ],
    ],
    [
      '«Needs you»: карточки галереи',
      [
        wrap(480, 'Вопрос треда.', M.galCard('q')),
        wrap(
          480,
          'Одобрение команды.',
          `<div class="k need" style="width:440px"><div class="k-h">${i5('shield-check', 's')}<span class="t tr">Migrate billing webhooks to v2</span><span class="m">codex wants to run a command</span></div><div class="k-b" style="padding-bottom:10px"><div class="k-code">pnpm db:migrate --env staging</div><div class="haz">${i5('triangle-alert', 's')}<span>Writes to a database outside this folder.</span></div></div><div class="k-f">${B5('Approve', 'p')}${B5('Allow for this session', 's')}<span class="grow"></span>${B5('Deny', 'd')}</div></div>`,
        ),
        wrap(480, 'Тред упал.', M.galCard('fail')),
        wrap(480, 'Тред закончил работу.', M.galCard('done')),
        wrap(
          480,
          'Ждут вашего решения: уроки, память, документы.',
          `<div class="k" style="width:440px"><div class="k-h">${i5('lightbulb', 's att')}<span class="t tr">3 lessons wait for your review</span><span class="m">from 2 threads</span></div><div class="rec-i">${i5('circle-dashed', 's att')}<span class="grow">Always dry-run migrations on staging first.</span></div><div class="rec-i">${i5('circle-dashed', 's att')}<span class="grow">Use the gateway fake for payment timeouts.</span></div><div class="k-f" style="padding-top:8px">${B5('Review', 'p')}${B5('Save all', 's')}<span class="grow"></span>${B5('Dismiss', 'g')}</div></div>`,
        ),
        wrap(
          480,
          'Напоминание из настроек.',
          `<div class="k" style="width:440px"><div class="k-h">${i5('settings', 's')}<span class="t tr">cursor is signed out</span><span class="m">Settings</span></div><div class="k-sub">2 threads use cursor and cannot start a turn until you sign in.</div><div class="k-f">${B5('Sign in to cursor', 'p')}<span class="grow"></span>${B5('Dismiss', 'g')}</div></div>`,
        ),
      ],
    ],
    [
      'Таймлайн, ответ с карточки, раскрытая карточка',
      [
        wrap(
          380,
          'Таймлайн: та же строка события, что в треде. Ответить и архивировать можно прямо отсюда.',
          `<div class="ins" style="width:340px;border-left:0;border-radius:12px;overflow:hidden"><div class="ins-t"><b style="font-size:13px;padding-left:6px">Timeline</b><span class="grow"></span><span class="a-ib">${i5('x')}</span></div><div class="ins-b" style="gap:0"><div class="ins-h">Today</div>${tlRow('16:02', 'message-circle-question', 'Fix the login redirect loop', 'asks which fix to take', '<span class="btn s" style="height:24px;padding:0 9px">Reply</span>')}${tlRow('15:58', 'circle-x', 'Flaky e2e on Safari', 'failed — the CLI exited with code 1')}${tlRow('15:44', 'git-pull-request', 'Checkout: retry failed payments', 'opened pull request #482')}${tlRow('15:31', 'check', 'Refactor the crawler queue', 'finished — merged #479', '<span class="btn g" style="height:24px;padding:0 6px">Archive</span>')}${tlRow('15:20', 'radio-tower', 'Manager', 'told 2 threads to rebase on main')}${tlRow('15:03', 'play', 'Migrate billing webhooks to v2', 'started')}</div></div>`,
          '" style="padding:20px',
        ),
        wrap(
          460,
          'Ответ с карточки на холсте — всплывающая карточка вопроса у кнопки.',
          `<div style="width:248px">${M.ccCard(CC.a2)}</div><div class="mn" style="margin-top:8px;padding:0;overflow:hidden"><div class="k need" style="border-radius:0;background:transparent"><div class="k-q" style="padding-top:12px">Which fix should the login redirect take?</div><div class="k-b" style="padding-bottom:8px">${M.optRow('Clear the stale session', 'The smaller change.', true)}${M.optRow('Follow the return address', 'Keeps the session.')}</div><div class="k-f">${B5('Next question', 'p')}<span class="fa" style="font-size:12px">1 of 2</span><span class="grow"></span>${B5('Decline', 'g')}</div></div></div>`,
        ),
        wrap(
          576,
          'Раскрытая на холсте карточка: шапка треда, его чат и поле в одну строку. Панели и инструменты — через «Open in Chats».',
          `<div style="position:relative;height:400px">${M.ccBlock('Atlas', PC.atlas, '4 threads · 1 working', M.openCard(), 2, 'left:0;top:0;width:536px')}</div>`,
        ),
      ],
    ],
  ];
  return g
    .map(
      ([h, list]) =>
        `<h3 class="sph">${h}</h3><div class="spx">${list.join('')}</div>`,
    )
    .join('');
};
M.page5 = (
  pal = 'ink',
  th = 'dark',
) => `<!doctype html><html lang="ru"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>Редизайн Geniro — шаг 5</title>
<link href="https://fonts.googleapis.com/css2?family=Inter:wght@400;500;600;700&family=JetBrains+Mono:wght@400;500&display=swap" rel="stylesheet">
<script src="https://cdn.jsdelivr.net/npm/lucide@1.52.0/dist/umd/lucide.min.js"></script>
<style>${M.cssPage1}${M.cssBase}${M.cssALayout}${M.cssPal}${M.css1}${M.cssV}${M.css2}${M.css3}${M.css4}${M.css5}
.shots4{display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:12px;align-items:start}
@container (max-width:760px){.shots4{grid-template-columns:minmax(0,1fr) minmax(0,1fr)}}
.shots4 figure{margin:0}.shots4 img{width:100%;height:auto;display:block;border-radius:8px;border:1px solid var(--pg-bd)}.shots4 figcaption{font-size:12px;color:var(--pg-mu);margin-top:5px}
.two{display:grid;grid-template-columns:minmax(0,1fr);gap:26px;margin-top:8px}
.rule{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:14px 40px;margin-top:14px}
@container (max-width:800px){.rule{grid-template-columns:minmax(0,1fr)}}
.rule h3{margin:0 0 3px}.rule p,.rule li{color:var(--pg-mu);font-size:14px}.rule ul{margin:0;padding-left:18px}.rule li{margin:3px 0}
</style></head><body><div class="pg">
<div class="eyebrow">Редизайн Geniro · шаг 5 из 13</div>
<h1>Command center</h1>
<p class="lead">Устройство страницы я не трогаю — оно сложилось из ваших прежних решений. Меняется вид: меньше рамок и значков, те же строки и карточки, что в Chats. Ниже два экрана десктопа, планшет и телефон, затем каждое состояние отдельно.</p>
<div class="bar"><div class="seg" role="group" aria-label="Тема макета"><button type="button" data-setth="dark" aria-pressed="true">Тёмная</button><button type="button" data-setth="light" aria-pressed="false">Светлая</button></div></div>
<div class="two">
${figc(1280, 800, M.desk5a(pal, th), 'Десктоп 1280 × 800: менеджер, три проектных блока, карточки по вниманию. Данные синтетические.')}
${figc(1280, 800, M.desk5b(pal, th), 'Десктоп: карточка треда раскрыта на месте, поверх холста — окно менеджера с вопросом треда.')}
</div>
<div class="stage2" style="grid-template-columns:minmax(0,1.62fr) repeat(2,minmax(0,1fr))">
${figc(834, 1112, M.tab5(pal, th), 'Планшет: галерея «Needs you» — одна карточка, соседние видны по краям', 'tabf')}
${figc(390, 844, M.phone5a(pal, th), 'Телефон: проекты и треды одной колонкой')}
${figc(390, 844, M.phone5b(pal, th), 'Телефон: чат менеджера на весь экран')}
</div>

<section><h2>Что остаётся и что меняется</h2>
<div class="rule">
<div><h3>Остаётся, как вы решали раньше</h3><ul><li>Страница — всегда холст; второго вида нет.</li><li>Проект — блок, один провод от менеджера к блоку.</li><li>Карточка раскрывается на месте, открытых может быть сколько угодно.</li><li>Чат менеджера — плавающее окно; «Needs you» — галерея по одной карточке; таймлайн — боковая панель без фильтров.</li><li>Ничего не мигает и не течёт: движется только индикатор работы.</li></ul></div>
<div><h3>Меняется</h3><ul><li>Шапка — одна строка вместо двух, та же высота, что на всех страницах.</li><li>Блок проекта — спокойная панель с цветной линией сверху вместо пунктирной рамки.</li><li>Карточка: значок статуса слева, как в списке чатов; три значка действий — при наведении.</li><li>Раскрытая карточка — только чат и поле в одну строку, без полосы из семи значков.</li><li>Вопросы, одобрения и события — те же карточки и строки, что в треде.</li></ul></div>
</div></section>

<section><h2>Все элементы и состояния</h2><p class="lead">Каждый фрагмент — в натуральную величину.</p>
${M.specs5(pal, th)}</section>

<section><h2>Решения этого шага</h2><p class="lead" style="margin-bottom:16px">Когда закончите — нажмите «Шаг 5 принят» в чате или напишите, что поправить.</p>
<div class="qs"><div>
<fieldset class="q"><legend>1. Главный вид страницы</legend>${optc('cc-view', 'canvas', 'Холст остаётся', 'Ваше прежнее решение; меняется только оформление.', true)}${optc('cc-view', 'explore', 'Покажи ещё вариант без холста', 'Список по проектам на всю ширину — добавлю отдельной страницей.')}</fieldset>
<fieldset class="q"><legend>2. Блок проекта</legend>${optc('cc-block', 'panel', 'Панель с цветной линией сверху и точкой в шапке', '', true)}${optc('cc-block', 'dashed', 'Пунктирная рамка цветом проекта', 'Как сейчас.')}</fieldset>
<fieldset class="q"><legend>3. Действия на карточке треда</legend>${optc('cc-actions', 'hover', 'Появляются при наведении; на телефоне видны всегда', '«Answer» и «Archive» видны всегда.', true)}${optc('cc-actions', 'always', 'Три значка видны всегда', 'Как сейчас.')}</fieldset>
</div><div>
<fieldset class="q"><legend>4. Раскрытая на холсте карточка</legend>${optc('cc-open-card', 'chat', 'Только чат и поле; остальное — через «Open in Chats»', '', true)}${optc('cc-open-card', 'tools', 'С полосой инструментов внутри', 'Как сейчас.')}</fieldset>
<fieldset class="q"><legend>5. Счётчики состояний</legend>${optc('cc-counters', 'header', 'В шапке, одной строкой с названием', '', true)}${optc('cc-counters', 'row', 'Отдельной строкой под шапкой', 'Как сейчас.')}</fieldset>
<fieldset class="q"><legend>6. Что поправить на этом экране</legend><textarea data-geniro-answer="notes" aria-label="Комментарии к шагу 5" placeholder="Чего не хватает на холсте, что мешает…"></textarea></fieldset>
</div></div></section>

<section><h2>Как сейчас</h2><p class="lead" style="margin-bottom:16px">Снимки со стенда на свежем main, десктоп.</p>
<div class="shots4"><figure><img src="${SP}/shots/d-command-center.png" alt="Сейчас: холст Command center"><figcaption>Холст: пунктирная рамка, три значка на каждой карточке</figcaption></figure><figure><img src="${SP}/s5/d-manager.png" alt="Сейчас: карточка треда раскрыта"><figcaption>Раскрытая карточка: внутри своя полоса из семи значков</figcaption></figure><figure><img src="${SP}/s5/d-manager2.png" alt="Сейчас: окно менеджера"><figcaption>Окно менеджера с вопросом треда</figcaption></figure><figure><img src="${SP}/s5/d-gallery.png" alt="Сейчас: галерея Needs you"><figcaption>Галерея «Needs you»</figcaption></figure></div></section>

<section><h2>Дальше</h2><p class="lead">Шаг 6 — Teams: библиотека, редактор команды, участник, стадии, версии.</p></section>
</div><script>${M.script1}</script></body></html>`;
M.css6 =
  '\n.mk .av.ak-m{background:#b9a0da}.mk .av.ak-k{background:#88aede}.mk .av.ak-t{background:#93c89b}.mk .av.ak-u{background:#b3ada2}.mk .av.ak-r{background:#e3a56f}.mk .av.ak-d{background:#e39ab4}\n.mk .av.xl{width:40px;height:40px;font-size:15px}\n.k.need,.cc-c.ask{box-shadow:none}\n.k.dock{box-shadow:0 0 0 1px var(--line)}\n.k.need::before,.k.dock::before,.cc-c.ask::before{content:"";position:absolute;left:0;top:11px;bottom:11px;width:3px;background:var(--att)}\n.cc-blk{box-shadow:0 0 0 1px var(--line)}\n.pg-main{flex:1;min-width:0;background:var(--bg2);display:flex;flex-direction:column;border-radius:10px 0 0 0;overflow:hidden}\n.pg-hd{height:46px;flex:none;border-bottom:1px solid var(--line);display:flex;justify-content:center}\n.pg-hd>div{width:100%;max-width:1120px;padding:0 24px;display:flex;align-items:center;gap:10px;min-width:0}\n.pg-bd{flex:1;min-height:0;overflow:hidden;display:flex;justify-content:center}\n.pg-bd>div{width:100%;max-width:1120px;padding:20px 24px 0;display:flex;flex-direction:column;gap:22px;min-width:0}\n.pg-bd>div>*{flex:none}\n.crumb{font-size:14px;font-weight:600;white-space:nowrap;display:flex;align-items:center;gap:8px;min-width:0}\n.crumb .p{color:var(--tx2);font-weight:400}\n.crumb .ic{color:var(--tx3)}\n.saved{font-size:12px;color:var(--tx3);display:inline-flex;align-items:center;gap:5px;white-space:nowrap}\n.sec-h{display:flex;align-items:center;gap:8px;margin-bottom:8px;min-width:0}\n.sec-h b{font-size:13px;font-weight:600}\n.sec-h .n{color:var(--tx3);font-size:12px}\n.sec-h .d{color:var(--tx3);font-size:12px}\n.sec-h .act{margin-left:auto;display:flex;gap:4px}\n.blk{background:var(--bg3);border-radius:10px;overflow:hidden}\n.mrow{display:flex;align-items:center;gap:12px;padding:9px 12px;min-width:0;font-size:13px}\n.mrow+.mrow{border-top:1px solid var(--line)}\n.mrow.on{background:var(--bg4)}\n.mrow .nm{font-weight:500}\n.mrow .rl{color:var(--tx2);font-size:12.5px}\n.mrow .r{margin-left:auto;display:flex;align-items:center;gap:8px;color:var(--tx3);font-size:12px;white-space:nowrap;padding-left:8px}\n.tcards{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:12px}\n.tcard{background:var(--bg3);border-radius:12px;padding:14px 16px;min-width:0;display:flex;flex-direction:column;gap:8px}\n.tcard .nm{font-size:14px;font-weight:600}\n.tcard .ds{font-size:12.5px;color:var(--tx2);line-height:1.45;display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical;overflow:hidden;min-height:36px}\n.tcard .ft{display:flex;align-items:center;gap:8px;font-size:12px;color:var(--tx3);margin-top:2px}\n.hero{display:flex;align-items:center;gap:16px;min-width:0}\n.hero .nm{font-size:20px;font-weight:600;letter-spacing:-.01em}\n.hero .ds{font-size:13px;color:var(--tx2);margin-top:2px}\n.figs{display:flex;gap:18px;font-size:12.5px;color:var(--tx2);flex-wrap:wrap;margin-top:8px}\n.figs b{color:var(--tx);font-weight:500}\n.ptabs{display:flex;gap:2px;border-bottom:1px solid var(--line);padding-bottom:8px}\n.jr{display:flex;align-items:stretch;gap:8px;min-width:0;overflow:hidden}\n.jn{background:var(--bg3);border-radius:10px;padding:8px 12px;min-width:0;flex:none}\n.jn .t{font-size:12.5px;font-weight:500;display:flex;align-items:center;gap:6px;white-space:nowrap}\n.jn .s{font-size:11.5px;color:var(--tx3);margin-top:3px;display:flex;align-items:center;gap:5px;white-space:nowrap}\n.jn .no{width:16px;height:16px;border-radius:8px;background:var(--bg4);font:500 10.5px/16px var(--sans);text-align:center;color:var(--tx2)}\n.jn.cur{box-shadow:0 0 0 1px var(--tx3)}\n.ja{align-self:center;color:var(--tx3);flex:none}\n.sht{width:420px;flex:none;background:var(--bg1);border-left:1px solid var(--line);display:flex;flex-direction:column;min-height:0}\n.sht-h{display:flex;align-items:center;gap:12px;padding:14px 12px 10px 16px;flex:none}\n.sht-b{flex:1;min-height:0;overflow:hidden;padding:12px 16px 14px;display:flex;flex-direction:column;gap:14px}\n.sht-b>*{flex:none}\n.fl{font-size:12px;color:var(--tx2);margin-bottom:5px;display:flex;align-items:center;gap:6px}\n.fl .h{color:var(--tx3);margin-left:auto}\n.inp{min-height:32px;border-radius:8px;background:var(--bg3);padding:7px 10px;font-size:13px;line-height:1.45;color:var(--tx)}\n.inp.ph{color:var(--tx3)}\n.srow{display:flex;align-items:center;gap:10px;min-height:34px;font-size:13px;min-width:0}\n.srow+.srow{box-shadow:inset 0 1px 0 var(--line)}\n.srow .v{margin-left:auto;color:var(--tx2);display:flex;align-items:center;gap:6px;white-space:nowrap}\n.sw{width:28px;height:16px;border-radius:8px;background:var(--bg4);position:relative;flex:none;display:block}\n.sw::after{content:"";position:absolute;left:2px;top:2px;width:12px;height:12px;border-radius:6px;background:var(--tx3)}\n.sw.on{background:var(--ac)}.sw.on::after{left:14px;background:var(--ac-ink)}\n.warnp{display:inline-flex;align-items:center;gap:5px;height:22px;padding:0 8px;border-radius:6px;background:var(--att-soft);color:var(--att);font-size:12px;font-weight:500;white-space:nowrap}\n.prob{position:relative;background:var(--att-soft);border-radius:9px;padding:9px 12px 9px 14px;font-size:12.5px;display:flex;align-items:center;gap:10px}\n.shr{height:5px;border-radius:3px;background:var(--bg4);overflow:hidden;flex:1;min-width:60px}\n.shr i{display:block;height:100%;background:var(--tx2);border-radius:3px}\n.tb{width:100%;font-size:12.5px}\n.tb .r{display:grid;align-items:center;border-top:1px solid var(--line);min-height:36px}\n.tb .r>div{padding:0 12px;min-width:0}\n.tb .r.h{border-top:0;min-height:30px}\n.tb .r.h>div{color:var(--tx3);font-size:11.5px}\n.tb .num{text-align:right}\n.mark{display:inline-flex;align-items:center;gap:4px;font-size:11.5px;border-radius:4px;padding:0 6px;line-height:18px;background:var(--bg4);color:var(--tx2);white-space:nowrap}\n.mark.g{color:var(--ok)}.mark.b{color:var(--bad)}\n.vr{display:flex;align-items:center;gap:12px;padding:10px 14px;font-size:12.5px;min-width:0}\n.vr+.vr{border-top:1px solid var(--line)}\n.vr .h{font-family:var(--mono);font-size:11.5px;color:var(--tx3)}\n.radio-c{display:flex;gap:10px;align-items:flex-start;padding:9px 12px;border-radius:9px;font-size:13px}\n.radio-c.on{background:var(--bg4)}\n.ap-pg2{flex:1;min-height:0;overflow:hidden;padding:4px 14px 0;display:flex;flex-direction:column;gap:16px}\n.ap-pg2>*{flex:none}\n.ap-pg2 .tcard .nm{font-size:16px}.ap-pg2 .tcard .ds{font-size:14px;min-height:0}.ap-pg2 .tcard .ft{font-size:13px}\n.ap-pg2 .mrow{font-size:15px;padding:11px 12px}.ap-pg2 .mrow .rl{font-size:13.5px}\n.ap-pg2 .inp{font-size:15px}.ap-pg2 .fl{font-size:13px}.ap-pg2 .srow{font-size:15px;min-height:42px}\n';
M.av6 = (k, extra = '') =>
  `<span class="av ak-${k} ${extra}">${{ m: 'M', k: 'K', t: 'T', r: 'R', d: 'D', u: 'S' }[k]}</span>`;
M.rail6 = (on) =>
  M.rail
    .replace('<div class="a-ni on">', '<div class="a-ni">')
    .replace(
      new RegExp('<div class="a-ni ">(<i data-lucide="' + on + '")'),
      '<div class="a-ni on">$1',
    );
M.tabsP = (on, list) =>
  `<div class="ptabs">${list.map(([t, n]) => `<span class="ins-tab ${t === on ? 'on' : ''}">${t}${n ? ` <span class="n num">${n}</span>` : ''}</span>`).join('')}</div>`;
M.teamCard = (o) =>
  `<div class="tcard ${o.hov ? 'hov' : ''}"><div class="row"><span class="avs" style="--avs-ring:var(--bg3)">${o.avs.map((k) => M.av6(k, 'lg')).join('')}</span><span class="grow"></span>${o.warn ? `<span class="warnp">${i6('triangle-alert', 'xs')}${o.warn} need${o.warn === 1 ? 's' : ''} setup</span>` : ''}${o.hov ? `<span class="q-ib">${i6('ellipsis', 's')}</span>` : ''}</div><div class="nm tr">${o.name}</div><div class="ds">${o.desc}</div><div class="ft"><span class="num tr">${o.meta}</span><span class="grow"></span>${o.proj ? `<span class="sc"><i class="l-gd" style="background:${o.pc}"></i>${o.proj}</span>` : ''}<span class="num" style="white-space:nowrap">${o.time}</span></div></div>`;
M.TEAMS = [
  {
    'avs': ['m', 'k', 't', 'r'],
    'name': 'Dev Team',
    'desc':
      'Manager, two engineers and a reviewer. Plans, builds, reviews and opens the pull request.',
    'meta': '4 members · 7 stages · 38 runs',
    'proj': 'Atlas',
    'pc': '#7ba4d8',
    'time': '2h ago',
  },
  {
    'avs': ['m', 'd'],
    'name': 'Docs pair',
    'desc': 'A writer and an editor for release notes and guides.',
    'meta': '2 members · 3 stages · 9 runs',
    'time': 'Yesterday',
    'warn': 1,
  },
  {
    'avs': ['k', 't', 'r'],
    'name': 'Bug bash',
    'desc':
      'Reproduce, fix, verify. No stages — the lead calls whoever is needed.',
    'meta': '3 members · no stages · 14 runs',
    'proj': 'Geniro app',
    'pc': '#b294d3',
    'time': 'Mon',
  },
  {
    'avs': ['m'],
    'name': 'Solo with a checker',
    'desc':
      'One agent that asks a second model to check its work before answering.',
    'meta': '1 member · 2 in its pool · 3 runs',
    'time': '12 Nov',
  },
];
M.memberRow = (k, name, role, cli, o = {}) =>
  `<div class="mrow ${o.on ? 'on' : ''}">${av6(k, 'lg')}<div class="grow" style="min-width:0"><div class="row" style="gap:7px"><span class="nm tr">${name}</span>${o.first ? `<span class="sc">${i6('zap', 'xs')}first message</span>` : ''}${o.pool ? `<span class="sc">pool of ${o.pool}</span>` : ''}${o.warn ? `<span class="warnp" style="height:18px;font-size:11px">${i6('triangle-alert', 'xs')}${o.warn}</span>` : ''}</div><div class="rl tr">${role}</div></div><span class="r"><span class="tr">${cli}</span><span class="num" style="width:56px;text-align:right">${o.size || ''}</span>${i6('chevron-right', 's')}</span></div>`;
M.members = (onK) =>
  `<div class="blk">${M.memberRow('m', 'Mira', 'Manager — runs the work and answers the user', 'claude · fable', { first: true, size: '~3.3k', on: onK === 'm' })}${M.memberRow('k', 'Kenji', 'Senior Engineer — makes the change', 'claude · sonnet', { size: '~3.5k', pool: 2, on: onK === 'k' })}${M.memberRow('t', 'Tess', 'QA — writes and runs the tests', 'cursor · gpt-5', { size: '~3.1k', warn: 'Sign in', on: onK === 't' })}${M.memberRow('r', 'Rae', 'Reviewer — reads every diff before a pull request', 'codex · default', { size: '~2.9k', on: onK === 'r' })}</div>`;
M.journey = (cur = 0, n = 4) => {
  const all = [
    ['Plan', ['m']],
    ['Build', ['k', 't']],
    ['Review', ['r']],
    ['Ship', ['m']],
  ].slice(0, n);
  return `<div class="jr"><div class="jn"><div class="t">${i6('zap', 'xs')}First message</div><div class="s">${av6('m')}Mira</div></div>${all.map(([t, who], i) => `<span class="ja">${i6('arrow-right', 's')}</span><div class="jn ${i + 1 === cur ? 'cur' : ''}"><div class="t"><span class="no">${i + 1}</span>${t}</div><div class="s"><span class="avs" style="--avs-ring:var(--bg3)">${who.map((k) => av6(k)).join('')}</span></div></div>`).join('')}<span class="ja">${i6('arrow-right', 's')}</span><div class="jn" style="background:transparent;box-shadow:inset 0 0 0 1px var(--line)"><div class="t" style="color:var(--tx2)">+${7 - n} more</div><div class="s">7 stages</div></div></div>`;
};
M.instr = () =>
  `<div class="blk"><div class="mrow">${i6('file-text', 's fa')}<div class="grow" style="min-width:0"><div class="nm tr">How we work on payments</div><div class="rl tr">Never touch the gateway client without a regression test…</div></div><span class="r"><span class="sc">Everyone</span><span class="num">~1.2k</span>${i6('ellipsis', 's')}</span></div><div class="mrow">${i6('file-text', 's fa')}<div class="grow" style="min-width:0"><div class="nm tr">Review checklist</div><div class="rl tr">Read the diff top to bottom; check migrations first…</div></div><span class="r"><span class="avs" style="--avs-ring:var(--bg3)">${av6('r')}${av6('m')}</span><span class="num">~640</span>${i6('ellipsis', 's')}</span></div></div>`;
M.teamHead = (o = {}) =>
  `<div class="pg-hd"><div><span class="crumb"><span class="p">Teams</span>${i6('chevron-right', 'xs')}<span class="tr">Dev Team</span></span><span class="saved">${o.saving ? '<span class="spin" style="width:10px;height:10px"></span>Saving…' : i6('check', 'xs') + 'Saved'}</span><span class="grow"></span>${B6('Change with chat', 's', 'messages-square')}<span class="a-ib">${i6('ellipsis')}</span></div></div>`;
M.teamHero = (o = {}) =>
  `<div class="hero" style="gap:14px"><span class="avs" style="--avs-ring:var(--bg2)">${['m', 'k', 't', 'r'].map((k) => M.av6(k, 'lg')).join('')}</span><div class="figs grow" style="margin-top:0"><span><b class="num">4</b> members</span><span><b class="num">7</b> stages</span><span><b class="num">38</b> runs</span><span><b class="num">$412</b> spent</span><span><b class="num">61h</b> worked</span>${o.narrow ? '' : '<span>default for <b>Atlas</b></span>'}</div><span class="warnp">${i6('triangle-alert', 'xs')}1 needs setup</span></div>`;
M.teamBody = (onK, n = 4) => `${M.teamHero()}${M.tabsP('Team', [
  ['Team', 0],
  ['Memory', 6],
  ['Statistics', 0],
])}
<div><div class="sec-h"><b>Members</b><span class="n">4 · ~12.8k tokens of instructions</span><span class="act">${B6('Add member', 'g', 'plus')}</span></div>${M.members(onK)}</div>
<div><div class="sec-h"><b>Stages</b><span class="n">7 · relay</span><span class="act">${B6('Edit stages', 'g', 'pencil')}</span></div>${M.journey(0, n)}</div>
<div><div class="sec-h"><b>Team instructions</b><span class="n">2 blocks</span><span class="act">${B6('Add block', 'g', 'plus')}</span></div>${M.instr()}</div>`;
M.css6b =
  '\n.kp{display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:1px;background:var(--line);border-radius:10px;overflow:hidden}\n.kp>div{background:var(--bg3);padding:12px 14px;min-width:0}\n.kp .l{font-size:12px;color:var(--tx2)}\n.kp .v{font-size:22px;font-weight:600;letter-spacing:-.01em;margin-top:4px;white-space:nowrap}\n.kp .s{font-size:12px;color:var(--tx3);margin-top:2px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}\n.ob{display:flex;height:5px;border-radius:3px;overflow:hidden;gap:2px;margin-top:9px}\n.ob i{display:block;height:100%}\n.sub-f{display:flex;gap:18px;font-size:12.5px;color:var(--tx2);flex-wrap:wrap}\n.sub-f b{color:var(--tx);font-weight:500}\n.seg3{display:inline-flex;background:var(--bg3);border-radius:8px;padding:2px;gap:2px}\n.seg3 span{height:24px;padding:0 10px;border-radius:6px;font-size:12.5px;color:var(--tx2);display:inline-flex;align-items:center;white-space:nowrap}\n.seg3 span.on{background:var(--bg4);color:var(--tx);font-weight:500}\n.find{height:32px;border-radius:8px;background:var(--bg3);display:flex;align-items:center;gap:8px;padding:0 10px;font-size:13px;color:var(--tx3)}\n.dl-h{display:flex;align-items:center;gap:10px;height:48px;padding:0 10px 0 18px;border-bottom:1px solid var(--line);font-size:14px;font-weight:600;flex:none}\n.dl-f{display:flex;align-items:center;gap:8px;padding:10px 14px;border-top:1px solid var(--line);flex:none}\n.stl{width:250px;flex:none;border-right:1px solid var(--line);padding:8px;display:flex;flex-direction:column;gap:2px}\n.stl .i{display:flex;align-items:center;gap:8px;height:36px;padding:0 8px;border-radius:7px;font-size:13px;min-width:0}\n.stl .i.on{background:var(--bg4)}\n.stl .i .no{width:18px;height:18px;border-radius:9px;background:var(--bg4);font:500 11px/18px var(--sans);text-align:center;color:var(--tx2);flex:none}\n.stl .i.on .no{background:var(--ac);color:var(--ac-ink)}\n.ste{flex:1;min-width:0;padding:14px 18px;display:flex;flex-direction:column;gap:12px}\n.pick{display:inline-flex;align-items:center;gap:6px;height:26px;padding:0 9px 0 4px;border-radius:13px;background:var(--bg3);font-size:12.5px;white-space:nowrap}\n.pick.q{padding:0 9px;color:var(--tx2);background:transparent;box-shadow:inset 0 0 0 1px var(--line)}\n.dfl{font-size:12.5px;line-height:1.6;padding:8px 12px;border-radius:8px;background:var(--bg3)}\n.dfl .a{color:var(--ok)}.dfl .d{color:var(--bad);text-decoration:line-through;text-decoration-color:color-mix(in srgb,var(--bad) 50%,transparent)}\n.dfl .k{color:var(--tx3);font-size:11.5px;display:block;margin-bottom:2px}\n.sbar{display:flex;height:6px;border-radius:3px;overflow:hidden;gap:2px;flex:1;min-width:80px}\n.sbar i{display:block;height:100%;border-radius:1px}\n.lg{display:flex;gap:14px;flex-wrap:wrap;font-size:11.5px;color:var(--tx3)}\n.lg span{display:inline-flex;align-items:center;gap:5px}\n.lg i{width:8px;height:8px;border-radius:2px;display:block}\n.emp6{display:flex;flex-direction:column;align-items:center;text-align:center;gap:6px;padding:34px 20px;color:var(--tx2);font-size:13px}\n.emp6 b{color:var(--tx);font-size:14px;font-weight:600}\n.bnr{display:flex;align-items:center;gap:10px;padding:8px 12px;border-radius:9px;background:var(--bg3);font-size:12.5px}\n.ap-pg2 .kp{grid-template-columns:repeat(2,minmax(0,1fr))}\n.ap-pg2 .sec-h b{font-size:15px}.ap-pg2 .sec-h .n{font-size:13px}\n.ap-pg2 .ins-tab{height:32px;font-size:14px;padding:0 12px}\n.ap-pg2 .jn .t{font-size:14px}.ap-pg2 .jn .s{font-size:12.5px}\n.ap-pg2 .hero .nm{font-size:22px}.ap-pg2 .figs{font-size:13.5px;gap:6px 14px}\n.ap-pg2 .prob{font-size:14px}\n.ap-pg2 .pick{height:32px;border-radius:16px;font-size:14px}\n.find{white-space:nowrap;overflow:hidden}.find .ic{flex:none}';
M.desk6 = (pal, th, label, inner) =>
  `<div class="mk desk" data-dir="a" data-pal="${pal}" data-th="${th}" role="img" aria-label="${label}">${M.titleBar}<div class="a-body">${M.rail6('users-round')}${inner}</div></div>`;
M.libHead =
  '<div class="pg-hd"><div><span class="crumb">Teams</span><span class="fa num" style="font-size:12.5px">4</span><span class="grow"></span><span class="btn g "><i data-lucide="upload" class="ic s"></i>Import</span><span class="btn p "><i data-lucide="plus" class="ic s"></i>New team</span></div></div>';
M.desk6a = (pal, th) =>
  M.desk6(
    pal,
    th,
    'Teams, десктоп: библиотека команд',
    `<div class="pg-main">${M.libHead}<div class="pg-bd"><div><div class="tcards">${M.TEAMS.map((t, i) => M.teamCard({ ...t, hov: i === 2 })).join('')}</div></div></div></div>`,
  );
M.shtTabs = (on) =>
  `<div class="row" style="gap:2px;padding:0 12px 10px 14px;border-bottom:1px solid var(--line);flex:none">${['Role', 'Model', 'Tools', 'Results'].map((t) => `<span class="ins-tab ${t === on ? 'on' : ''}">${t}</span>`).join('')}</div>`;
M.sheetHead = (k, name, sub, o = {}) =>
  `<div class="sht-h">${av6(k, 'xl')}<div class="grow" style="min-width:0"><div class="tr" style="font-size:15px;font-weight:600">${name}</div><div class="tr" style="font-size:12.5px;color:var(--tx2);margin-top:1px">${sub}</div></div><span class="a-ib">${i6('ellipsis')}</span>${o.noClose ? '' : `<span class="a-ib">${i6('x')}</span>`}</div>`;
M.probBanner = (t, s, b, st = 'margin:0 16px 12px') =>
  `<div class="prob" style="${st}">${i6('triangle-alert', 's att')}<div class="grow" style="min-width:0"><div style="font-weight:500">${t}</div><div style="color:var(--tx2);margin-top:1px">${s}</div></div>${B6(b, 's')}</div>`;
M.sizeLine = () =>
  `<div><div class="row" style="gap:10px;font-size:12px;color:var(--tx2)"><span class="num" style="color:var(--tx)">~3.1k tokens</span><span>every turn</span><div class="sbar"><i style="width:26%;background:var(--tx)"></i><i style="width:39%;background:var(--tx2)"></i><i style="width:20%;background:var(--tx3)"></i><i style="width:15%;background:var(--bg4)"></i></div></div><div class="lg" style="margin-top:7px"><span><i style="background:var(--tx)"></i>Own 820</span><span><i style="background:var(--tx2)"></i>Team blocks 1.2k</span><span><i style="background:var(--tx3)"></i>Stage 640</span><span><i style="background:var(--bg4)"></i>Geniro 480</span></div></div>`;
M.shtRole = (
  o = {},
) => `<div><div class="fl">Name</div><div class="inp">Tess</div></div>
<div><div class="fl">Character<span class="h">optional</span></div><div class="inp">Skeptical and terse. Asks for proof before agreeing.</div></div>
<div><div class="fl">Role<span class="h">other members see this</span></div><div class="inp">QA — writes and runs the tests</div></div>
<div><div class="fl">Instructions<span class="h">only Tess sees this</span></div><div class="inp" style="min-height:${o.short ? 96 : 150}px">Write the failing test first, then run the whole suite — never a single spec.<br><br>Report what you ran and its output. If a test is flaky, say so and stop; do not retry around it.<br><br>Never edit code outside <span style="font-family:var(--mono);font-size:12px">__tests__/</span> — ask Kenji.</div></div>
${M.sizeLine()}`;
M.shtModel = () => `<div><div class="blk" style="padding:2px 12px">${[
  ['Agent', 'cursor'],
  ['Profile', 'Default profile'],
  ['Model', 'gpt-5'],
  ['Effort', 'high'],
  ['Approval', 'ask'],
  ['Auto-compact', 'at 80%'],
]
  .map(
    ([a, b]) =>
      `<div class="srow"><span>${a}</span><span class="v">${b}${i6('chevrons-up-down', 'xs fa')}</span></div>`,
  )
  .join(
    '',
  )}<div class="srow"><span>Code mode</span><span class="v"><i class="sw"></i></span></div></div></div>
<div><div class="sec-h"><b>Pool</b><span class="n">more seats for this member</span></div><div class="blk"><div class="mrow"><span class="num fa" style="width:14px">1</span><span class="grow tr">cursor · gpt-5</span><span class="r">this member</span></div><div class="mrow"><span class="num fa" style="width:14px">2</span><span class="grow tr">codex · default</span><span class="r">${i6('x', 's')}</span></div></div><div style="margin-top:6px">${B6('Add pool member', 'g', 'plus')}</div></div>`;
M.shtTools =
  () => `<div class="row" style="justify-content:space-between"><span style="font-size:13px">Loads</span><span class="seg3"><span class="on">All servers</span><span>Only picked</span></span></div>
<div class="blk">${[
    ['linear', '12 tools', 1],
    ['github', '31 tools', 1],
    ['playwright', '22 tools', 0],
  ]
    .map(
      ([n, t, on]) =>
        `<div class="mrow">${i6('plug', 's fa')}<span class="grow tr" style="font-family:var(--mono);font-size:12.5px">${n}</span><span class="r">${t}<i class="sw ${on ? 'on' : ''}"></i></span></div>`,
    )
    .join(
      '',
    )}<div class="mrow">${i6('plug', 's fa')}<span class="grow tr" style="font-family:var(--mono);font-size:12.5px">figma</span><span class="r"><span class="warnp" style="height:18px;font-size:11px">Not signed in</span>${B6('Sign in', 's', '', '')}</span></div></div>
<div class="row" style="gap:4px">${B6('Add server', 'g', 'plus')}${B6('Edit JSON', 'g', 'braces')}</div>`;
M.shtResults =
  () => `<div class="kp" style="grid-template-columns:repeat(3,minmax(0,1fr))">${[
    ['Runs', '38', ''],
    ['Cost', '$96', '$2.53 a run'],
    ['Worked', '14h', '22m a run'],
    ['Turns', '412', '11 a run'],
    ['Clean runs', '84%', '32 of 38'],
    ['Tool errors', '3%', '41 of 1.3k'],
  ]
    .map(
      ([l, v, s]) =>
        `<div style="padding:10px 12px"><div class="l">${l}</div><div class="v" style="font-size:17px">${v}</div><div class="s">${s || '&nbsp;'}</div></div>`,
    )
    .join('')}</div>
<div><div class="sec-h"><b>Changes and their effect</b><span class="n">newest first</span></div><div class="blk"><div class="mrow"><div class="grow" style="min-width:0"><div class="tr">Review checklist added</div><div class="rl">28 Nov · 2 runs since</div></div><span class="r"><span class="mark">Too few runs</span></span></div><div class="mrow"><div class="grow" style="min-width:0"><div class="tr">Instructions shortened</div><div class="rl">12 Nov · 9 runs since</div></div><span class="r"><span class="mark g">Better</span></span></div><div class="mrow"><div class="grow" style="min-width:0"><div class="tr">Model gpt-5-mini → gpt-5</div><div class="rl">3 Nov · 21 runs since</div></div><span class="r"><span class="mark">Mixed</span></span></div></div></div>
<div><div class="sec-h"><b>Analysis marks</b><span class="n">newest first</span></div><div class="blk"><div class="mrow"><div class="grow" style="min-width:0"><div class="tr">Refund flow fix</div><div class="rl">27 Nov · judged by claude · fable</div></div><span class="r"><span class="mark g">Clean</span></span></div><div class="mrow"><div class="grow" style="min-width:0"><div class="tr">Flaky e2e on Safari</div><div class="rl">25 Nov · judged by claude · fable</div></div><span class="r"><span class="mark b">Reopened 1</span></span></div></div></div>`;
M.sheet6 = (tab = 'Role', o = {}) =>
  `<div class="sht" ${o.st ? `style="${o.st}"` : ''}>${M.sheetHead('t', 'Tess', 'cursor · gpt-5 · QA', o)}${o.noProb ? '' : M.probBanner('Not signed in to cursor', 'Tess can’t start until this CLI is signed in.', 'Sign in')}${M.shtTabs(tab)}<div class="sht-b">${M['sht' + tab](o)}</div></div>`;
M.desk6b = (pal, th) =>
  M.desk6(
    pal,
    th,
    'Teams, десктоп: страница команды и открытый участник',
    `<div class="pg-main" style="border-radius:10px 0 0 0">${M.teamHead()}<div class="pg-bd"><div>${M.teamBody('t', 3)}</div></div></div>${M.sheet6('Role')}`,
  );
M.kpis =
  () => `<div class="kp"><div><div class="l">Runs</div><div class="v num">38</div><div class="s">9 this week</div></div><div><div class="l">Cost</div><div class="v num">$412</div><div class="s">$10.84 a run</div></div><div><div class="l">Worked</div><div class="v num">61h</div><div class="s">1h 36m a run</div></div><div><div class="l">Outcomes</div><div class="v num">31 <span style="font-size:13px;font-weight:400;color:var(--tx2)">done</span></div><div class="ob"><i style="width:82%;background:var(--ok)"></i><i style="width:13%;background:var(--tx3)"></i><i style="width:5%;background:var(--bad)"></i></div></div></div>
<div class="sub-f"><span><b class="num">1,240</b> turns</span><span><b class="num">86%</b> goals achieved</span><span><b class="num">214</b> hand-offs</span><span><b class="num">5</b> partial · <b class="num">2</b> failed</span></div>`;
M.MS = [
  ['m', 'Mira', 38, 310, '$148', 36, '19h'],
  ['k', 'Kenji', 36, 498, '$141', 34, '24h'],
  ['t', 'Tess', 38, 412, '$96', 23, '14h'],
  ['r', 'Rae', 31, 20, '$27', 7, '4h'],
];
M.byMember = (cols = '1.5fr 60px 60px 70px 1.2fr 60px') =>
  `<div class="blk tb"><div class="r h" style="grid-template-columns:${cols}"><div>Member</div><div class="num">Runs</div><div class="num">Turns</div><div class="num">Cost</div><div>Share of cost</div><div class="num">Worked</div></div>${M.MS.map(([k, n, r, t, c, s, w]) => `<div class="r" style="grid-template-columns:${cols}"><div class="row">${av6(k)}<span class="tr">${n}</span></div><div class="num">${r}</div><div class="num">${t}</div><div class="num">${c}</div><div class="row"><div class="shr"><i style="width:${s * 2.6}%"></i></div><span class="num fa" style="width:30px;text-align:right">${s}%</span></div><div class="num">${w}</div></div>`).join('')}</div>`;
M.howWorks = (cols = '1.3fr 1.3fr 70px 70px 70px 70px') =>
  `<div class="blk tb"><div class="r h" style="grid-template-columns:${cols}"><div>Member</div><div>Latest marks</div><div class="num">Clean runs</div><div class="num">Answered</div><div class="num">Tool errors</div><div class="num">Reopened</div></div>${[
    ['m', 'Mira', ['g:Clean', ':Slow hand-off'], '89%', '—', '1%', '2'],
    ['k', 'Kenji', ['g:Clean'], '81%', '96%', '4%', '5'],
    ['t', 'Tess', ['g:Clean', 'b:Reopened 1'], '84%', '99%', '3%', '3'],
    ['r', 'Rae', [':Not assessed'], '—', '100%', '0%', '0'],
  ]
    .map(
      ([k, n, marks, a, b, c, d]) =>
        `<div class="r" style="grid-template-columns:${cols}"><div class="row">${av6(k)}<span class="tr">${n}</span></div><div class="row" style="gap:4px;overflow:hidden">${marks
          .map((m) => {
            const [c2, t] = m.split(':');
            return `<span class="mark ${c2}">${t}</span>`;
          })
          .join(
            '',
          )}</div><div class="num">${a}</div><div class="num">${b}</div><div class="num">${c}</div><div class="num">${d}</div></div>`,
    )
    .join('')}</div>`;
M.callsTbl = () =>
  `<div class="blk">${[
    ['m', 'k', '96 calls', 'avg 14m'],
    ['m', 't', '71 calls', 'avg 9m'],
    ['k', 't', '38 calls', 'avg 6m'],
    ['m', 'r', '31 calls', 'avg 5m'],
  ]
    .map(
      ([a, b, c, d]) =>
        `<div class="mrow" style="padding:8px 12px">${av6(a)}${i6('arrow-right', 'xs fa')}${av6(b)}<span class="grow"></span><span class="r"><span class="num" style="color:var(--tx)">${c}</span><span class="num">${d}</span></span></div>`,
    )
    .join('')}</div>`;
M.toolsTbl = () =>
  `<div class="blk">${[
    ['Bash', '1,204', '2%'],
    ['Edit', '866', '0%'],
    ['linear', '86', '5%'],
    ['playwright', '54', '11%'],
  ]
    .map(
      ([a, b, c]) =>
        `<div class="mrow" style="padding:8px 12px"><span class="tr" style="font-family:var(--mono);font-size:12.5px">${a}</span><span class="grow"></span><span class="r"><span class="num" style="color:var(--tx)">${b}</span><span class="num" style="width:64px;text-align:right">${c} errors</span></span></div>`,
    )
    .join('')}</div>`;
M.stagesTbl = () =>
  `<div class="blk tb"><div class="r h" style="grid-template-columns:1.4fr 90px 90px 100px"><div>Stage</div><div class="num">Entered</div><div class="num">Avg time</div><div class="num">Sent back</div></div>${[
    ['1', 'Plan', 38, '6m', 0],
    ['2', 'Build', 38, '48m', 7],
    ['3', 'Review', 36, '9m', 5],
    ['4', 'Ship', 31, '4m', 0],
  ]
    .map(
      ([n, t, a, b, c]) =>
        `<div class="r" style="grid-template-columns:1.4fr 90px 90px 100px"><div class="row"><span class="fa num" style="width:12px">${n}</span>${t}</div><div class="num">${a}</div><div class="num">${b}</div><div class="num">${c || '—'}</div></div>`,
    )
    .join('')}</div>`;
M.tab6 = (
  pal,
  th,
) => `<div class="mk tab" data-dir="a" data-pal="${pal}" data-th="${th}" role="img" aria-label="Teams, планшет: вкладка Statistics"><div class="tab-sb"><span>9:41</span><span class="row" style="gap:5px">${i6('wifi', 's')}${i6('battery-full')}</span></div><div class="a-body">${M.rail6('users-round')}<div class="pg-main" style="border-radius:12px 0 0 0">${M.teamHead()}<div class="pg-bd"><div>${M.teamHero({ narrow: true })}${M.tabsP(
  'Statistics',
  [
    ['Team', 0],
    ['Memory', 6],
    ['Statistics', 0],
  ],
)}
${M.kpis()}
<div><div class="sec-h"><b>By member</b></div>${M.byMember('1.3fr 60px 64px 68px 1.2fr 80px')}</div>
<div><div class="sec-h"><b>How each member works</b><span class="n">from thread analyses</span></div>${M.howWorks('1fr 1.5fr 92px 86px 92px 92px')}</div>
<div style="display:grid;grid-template-columns:minmax(0,1fr) minmax(0,1fr);gap:16px"><div><div class="sec-h"><b>Calls between members</b></div>${M.callsTbl()}</div><div><div class="sec-h"><b>Tools and MCP servers</b></div>${M.toolsTbl()}</div></div>
<div><div class="sec-h"><b>Stages</b></div>${M.stagesTbl()}</div>
</div></div></div></div></div>`;
M.tabs6p =
  '<div class="ap-tabs"><div class="ap-tab "><i data-lucide="message-square" class="ic "></i><span>Chats</span><span class="a-badge">3</span></div><div class="ap-tab "><i data-lucide="radio-tower" class="ic "></i><span>Command</span></div><div class="ap-tab "><i data-lucide="square-kanban" class="ic "></i><span>Tasks</span></div><div class="ap-tab on"><i data-lucide="users-round" class="ic "></i><span>Teams</span></div><div class="ap-tab "><i data-lucide="ellipsis" class="ic "></i><span>More</span></div></div><div style="background:var(--bg1)"><div class="home"><i></i></div></div>';
M.phone6 = (pal, th, label, inner) =>
  `<div class="mk phone" data-dir="a" data-pal="${pal}" data-th="${th}" role="img" aria-label="${label}">${M.statusBar}${inner}</div>`;
M.phone6a = (pal, th) =>
  M.phone6(
    pal,
    th,
    'Teams, телефон: библиотека команд',
    `<div class="ap-h"><span class="ttl grow">Teams</span><span class="ap-ib">${i6('upload', 'l')}</span><span class="ap-ib" style="background:var(--ac);color:var(--ac-ink)">${i6('plus', 'l')}</span></div><div class="ap-pg2">${M.TEAMS.slice(
      0,
      3,
    )
      .map(M.teamCard)
      .join('')
      .replace(/gap:8px/g, 'gap:8px')}</div>${M.tabs6p}`,
  ).replace(/class="tcard"/g, 'class="tcard" style="gap:7px"');
M.pBack = (t, s, right = '') =>
  `<div class="ap-th"><span class="ap-ib">${i6('chevron-left', 'l')}</span><div class="grow" style="min-width:0"><div class="t tr">${t}</div>${s ? `<div class="s"><span class="tr">${s}</span></div>` : ''}</div>${right || `<span class="ap-ib">${i6('ellipsis', 'l')}</span>`}</div>`;
M.phone6b = (pal, th) =>
  M.phone6(
    pal,
    th,
    'Teams, телефон: страница команды',
    `${M.pBack('Dev Team', 'Saved', `<span class="ap-ib">${i6('messages-square', 'l')}</span><span class="ap-ib">${i6('ellipsis', 'l')}</span>`)}<div class="ap-pg2" style="padding-top:14px"><div class="hero" style="align-items:flex-start;gap:12px"><span class="avs" style="--avs-ring:var(--bg2)">${['m', 'k', 't', 'r'].map((k) => av6(k, 'lg')).join('')}</span><div class="grow" style="min-width:0"><div class="figs" style="margin-top:4px"><span><b class="num">38</b> runs</span><span><b class="num">$412</b></span><span><b class="num">61h</b> worked</span></div></div></div>
<div class="prob">${i6('triangle-alert', 's att')}<span class="grow">Tess is not signed in to cursor</span>${B6('Sign in', 's')}</div>
${M.tabsP('Team', [
  ['Team', 0],
  ['Memory', 6],
  ['Statistics', 0],
])}
<div><div class="sec-h"><b>Members</b><span class="n">4</span><span class="act">${B6('Add', 'g', 'plus')}</span></div><div class="blk">${[
      ['m', 'Mira', 'Manager', 'first message'],
      ['k', 'Kenji', 'Senior Engineer', 'pool of 2'],
      ['t', 'Tess', 'QA', ''],
      ['r', 'Rae', 'Reviewer', ''],
    ]
      .map(
        ([k, n, r, tag]) =>
          `<div class="mrow">${av6(k, 'lg')}<div class="grow" style="min-width:0"><div class="nm tr">${n}</div><div class="rl tr">${r}${tag ? ' · ' + tag : ''}</div></div>${k === 't' ? i6('triangle-alert', 's att') : ''}${i6('chevron-right', 's fa')}</div>`,
      )
      .join('')}</div></div>
<div><div class="sec-h"><b>Stages</b><span class="n">7 · relay</span><span class="act">${B6('Edit', 'g', 'pencil')}</span></div>${M.journey(0, 2)}</div>
</div>${M.tabs6p}`,
  );
M.phone6c = (pal, th) =>
  M.phone6(
    pal,
    th,
    'Teams, телефон: участник на весь экран',
    `${M.pBack('Dev Team', '', '')}<div class="sht-h" style="padding:14px 14px 10px">${M.av6('t', 'xl')}<div class="grow" style="min-width:0"><div class="tr" style="font-size:18px;font-weight:600">Tess</div><div class="tr" style="font-size:13.5px;color:var(--tx2);margin-top:1px">cursor · gpt-5 · QA</div></div></div>
<div class="ap-pg2" style="gap:14px"><div class="prob">${i6('triangle-alert', 's att')}<span class="grow">Not signed in to cursor</span>${B6('Sign in', 's')}</div>
<div class="row" style="gap:2px">${['Role', 'Model', 'Tools', 'Results'].map((t) => `<span class="ins-tab ${t === 'Role' ? 'on' : ''}">${t}</span>`).join('')}</div>
<div><div class="fl">Name</div><div class="inp">Tess</div></div>
<div><div class="fl">Character<span class="h">optional</span></div><div class="inp">Skeptical and terse. Asks for proof before agreeing.</div></div>
<div><div class="fl">Role<span class="h">other members see this</span></div><div class="inp">QA — writes and runs the tests</div></div>
<div><div class="fl">Instructions<span class="h">only Tess sees this</span></div><div class="inp" style="min-height:150px">Write the failing test first, then run the whole suite — never a single spec.<br><br>Report what you ran and its output. If a test is flaky, say so and stop; do not retry around it.</div></div>${M.sizeLine()}</div><div style="background:var(--bg2)">${M.homeBar}</div>`,
  );
M.phone6d = (pal, th) =>
  M.phone6(
    pal,
    th,
    'Teams, телефон: редактор стадий',
    `<div class="ap-th"><span class="ap-ib">${i6('x', 'l')}</span><div class="grow" style="min-width:0"><div class="t tr">Stages</div><div class="s"><span class="tr">7 of 20 · relay</span></div></div>${B6('Done', 'p', '', '')}</div>
<div class="ap-qf" style="padding-top:10px">${[
      ['1', 'Plan'],
      ['2', 'Build'],
      ['3', 'Review'],
      ['4', 'Ship'],
      ['5', 'Verify'],
    ]
      .map(
        ([n, t]) =>
          `<span class="l-q ${n === '2' ? 'on' : ''}"><span class="n num">${n}</span>${t}</span>`,
      )
      .join('')}</div>
<div class="ap-pg2" style="gap:14px;padding-top:8px"><div><div class="fl">Title</div><div class="inp">Build</div></div>
<div><div class="fl">How to work</div><div class="inp" style="min-height:104px">Kenji makes the change on a branch. Tess writes the failing test first and runs the whole suite when Kenji says it is ready.</div></div>
<div><div class="fl">Goal</div><div class="inp">The change is on a branch and the full check passes.</div><div class="srow" style="margin-top:6px;font-size:14px"><span class="grow">Goals must be recorded before leaving</span><i class="sw on"></i></div></div>
<div><div class="fl">Responsible<span class="h">the first one leads</span></div><div class="row" style="flex-wrap:wrap;gap:6px"><span class="pick">${av6('k')}Kenji</span><span class="pick">${av6('t')}Tess</span><span class="pick q">${i6('plus', 'xs')}Add</span></div></div>
<div><div class="fl">Next stages</div><div class="row" style="flex-wrap:wrap;gap:6px"><span class="pick" style="padding-left:9px">3 · Review</span><span class="pick" style="padding-left:9px">1 · Plan</span><span class="pick q">${i6('plus', 'xs')}Add</span></div></div>
<div class="row">${B6('Delete stage', 'd', 'trash-2')}<span class="grow"></span>${B6('Preview graph', 'g', 'workflow')}</div></div><div style="background:var(--bg2)">${M.homeBar}</div>`,
  );
M.dlg6 = (w, title, body, foot = '', sub = '') =>
  `<div class="dlg" style="width:${w}px;display:flex;flex-direction:column"><div class="dl-h"><span class="tr">${title}</span>${sub ? `<span class="fa" style="font-weight:400;font-size:12.5px;white-space:nowrap">${sub}</span>` : ''}<span class="grow"></span><span class="a-ib">${i6('x')}</span></div>${body}${foot ? `<div class="dl-f">${foot}</div>` : ''}</div>`;
M.stagesDlg = () =>
  M.dlg6(
    820,
    'Stages',
    `<div style="display:flex;min-height:0"><div class="stl">${[
      ['1', 'Plan', ['m']],
      ['2', 'Build', ['k', 't']],
      ['3', 'Review', ['r']],
      ['4', 'Ship', ['m']],
      ['5', 'Verify', ['t']],
      ['6', 'Docs', ['m']],
      ['7', 'Close', ['m']],
    ]
      .map(
        ([n, t, who]) =>
          `<div class="i ${n === '2' ? 'on' : ''}">${i6('grip-vertical', 'xs fa')}<span class="no">${n}</span><span class="grow tr">${t}</span><span class="avs" style="--avs-ring:${n === '2' ? 'var(--bg4)' : 'var(--bg2)'}">${who.map((k) => av6(k)).join('')}</span></div>`,
      )
      .join(
        '',
      )}<div class="i" style="color:var(--tx2)">${i6('plus', 's')}<span>Add stage</span><span class="grow"></span><span class="fa num" style="font-size:12px">7 of 20</span></div></div>
<div class="ste"><div><div class="fl">Title</div><div class="inp">Build</div></div>
<div><div class="fl">How to work</div><div class="inp" style="min-height:74px">Kenji makes the change on a branch. Tess writes the failing test first and runs the whole suite when Kenji says it is ready.</div></div>
<div><div class="fl">Goal</div><div class="inp">The change is on a branch and the full check passes.</div><div class="row" style="margin-top:8px;font-size:12.5px;color:var(--tx2)"><i class="sw on"></i>Goals must be recorded before the run leaves this stage</div></div>
<div style="display:grid;grid-template-columns:minmax(0,1fr) minmax(0,1fr);gap:16px"><div><div class="fl">Responsible<span class="h">the first one leads</span></div><div class="row" style="flex-wrap:wrap;gap:6px"><span class="pick">${av6('k')}Kenji</span><span class="pick">${av6('t')}Tess</span><span class="pick q">${i6('plus', 'xs')}Add</span></div></div><div><div class="fl">Next stages</div><div class="row" style="flex-wrap:wrap;gap:6px"><span class="pick" style="padding-left:9px">3 · Review</span><span class="pick" style="padding-left:9px">1 · Plan</span><span class="pick q">${i6('plus', 'xs')}Add</span></div></div></div>
<div>${B6('Delete stage', 'd', 'trash-2')}</div></div></div>`,
    `<span class="seg3"><span>One lead</span><span class="on">Relay</span></span>${B6('Preview graph', 'g', 'workflow')}<span class="grow"></span>${B6('Cancel', 'g')}${B6('Done', 'p')}`,
    '7 of 20',
  );
M.versionsDlg = () =>
  M.dlg6(
    820,
    'Versions',
    `<div style="display:flex;min-height:0"><div class="stl" style="width:300px;gap:0;padding:0">${[
      ['6', 'a41f9c2', 'Current · 28 Nov', '2 runs · $9.10 a run', '+18 −4', 0],
      ['5', '7c0be11', '12 Nov', '9 runs · $9.84 a run', '+6 −31', 1],
      ['4', 'e2d4a07', '3 Nov', '21 runs · $11.60 a run', '+2 −2', 0],
      ['3', '19aa3f5', '24 Oct', '4 runs · $12.05 a run', '+44 −0', 0],
      ['2', 'c88e102', '20 Oct', '2 runs · $14.40 a run', '+9 −3', 0],
    ]
      .map(
        ([n, h, d, r, pm, on]) =>
          `<div class="vr" style="${on ? 'background:var(--bg4)' : ''}"><div class="grow" style="min-width:0"><div class="row" style="gap:7px"><b style="font-weight:600">#${n}</b><span class="h">${h}</span><span class="grow"></span><span class="num" style="font-size:11.5px"><span class="ok">${pm.split(' ')[0]}</span> <span class="bad">${pm.split(' ')[1]}</span></span></div><div style="color:var(--tx2);margin-top:2px" class="tr">${d} · ${r}</div></div></div>`,
      )
      .join('')}</div>
<div class="ste" style="gap:10px"><div class="row"><b style="font-size:13px;font-weight:600">#5</b><span class="fa" style="font-size:12.5px">what changed from #4 · by an analysis · 12 Nov, 10:20</span></div>
<div class="dfl"><span class="k">Tess · instructions</span><span class="d">Retry a flaky test up to three times before reporting it.</span><br><span class="a">If a test is flaky, say so and stop; do not retry around it.</span></div>
<div class="dfl"><span class="k">Team instructions · removed block</span><span class="d">Old release checklist — for everyone</span></div>
<div class="dfl"><span class="k">Stage 3 · Review · next stages</span><span class="d">4 · Ship</span> <span class="a">4 · Ship, 2 · Build</span></div>
<div class="row" style="margin-top:auto;padding-top:6px"><span class="fa" style="font-size:12.5px">Restoring makes a new version; nothing is lost.</span><span class="grow"></span>${B6('Restore #5', 's', 'rotate-ccw')}</div></div></div>`,
    '',
    '38 runs · 6 versions · $10.84 a run',
  );
M.memTab = (
  empty,
) => `<div class="row" style="gap:10px"><div class="find grow">${i6('search', 's')}Search team memories</div><span class="row" style="gap:8px;font-size:12.5px;color:var(--tx2)">Lessons<span class="seg3"><span class="on">Inherit</span><span>On</span><span>Off</span></span></span>${B6('New memory', 's', 'plus')}</div>
${
  empty
    ? `<div class="empty">${i6('brain', 'l fa')}<b>No team memories yet</b><span>What members save with <span style="font-family:var(--mono);font-size:12px">memory_save</span> for this team lands here.</span></div>`
    : `<div class="blk">${[
        [
          'Refunds over $500 need two approvals',
          'Never auto-approve; ask the user and quote the policy line.',
          'Refund flow fix · 27 Nov · saved by Mira',
        ],
        [
          'The staging database is shared',
          'Seed with the scratch prefix; never truncate a table.',
          'Seed script cleanup · 21 Nov · saved by Kenji',
        ],
        [
          'Safari needs the legacy cookie path',
          'The e2e suite fails without it; see the note in the test config.',
          'Flaky e2e on Safari · 25 Nov · saved by Tess',
        ],
      ]
        .map(
          ([t, d, s]) =>
            `<div class="mrow" style="align-items:flex-start;padding:10px 12px"><div class="grow" style="min-width:0"><div class="nm tr">${t}</div><div class="rl tr">${d}</div><div class="tr" style="font-size:11.5px;color:var(--tx3);margin-top:3px">${s}</div></div><span class="q-ib">${i6('ellipsis', 's')}</span></div>`,
        )
        .join('')}</div>`
}`;
M.hdState = (st) =>
  `<div class="pg-hd" style="background:var(--bg2)"><div style="padding:0 16px"><span class="crumb"><span class="p">Teams</span>${i6('chevron-right', 'xs')}<span class="tr">Dev Team</span></span>${st}<span class="grow"></span>${B6('Change with chat', 's', 'messages-square')}<span class="a-ib">${i6('ellipsis')}</span></div></div>`;
M.specs6 = (pal, th) =>
  M.specs6src(pal, th)
    .replace(
      'Changed elsewhere — your edits are not saved',
      'Changed elsewhere · not saved',
    )
    .replace('Mira · MCP server figma not found', 'Mira · figma server missing')
    .replace('Tess · not signed in to cursor', 'Tess · cursor not signed in')
    .replace(
      `<div class="mn-i">${i6('zap', 's')}<span>Make first-message member</span></div>`,
      '',
    )
    .replace(
      `<div class="mn-i">${i6('copy', 's')}<span>Duplicate</span></div>`,
      '',
    )
    .replace(
      'Меню участника: редкие действия убраны с листа.',
      'Меню участника: смена картинки и удаление убраны с листа сюда.',
    )
    .replace(
      'flex-basis:520px"><div class="fit" data-w="520" style="max-width:520px"><div style="width:520px"><div class="mk sp-b sp-col" data-dir="a" data-pal="' +
        pal +
        '" data-th="' +
        th +
        '"><div class="row" style="gap:10px"><div class="find grow">',
      'flex-basis:620px"><div class="fit" data-w="620" style="max-width:620px"><div style="width:620px"><div class="mk sp-b sp-col" data-dir="a" data-pal="' +
        pal +
        '" data-th="' +
        th +
        '"><div class="row" style="gap:10px"><div class="find grow">',
    );
M.fix6 = (pal, th) => {
  const wrap = (w, c, body, cls = 'sp-pad') =>
    `<figure class="sp" style="flex-basis:${w}px"><div class="fit" data-w="${w}" style="max-width:${w}px"><div style="width:${w}px"><div class="mk sp-b ${cls}" data-dir="a" data-pal="${pal}" data-th="${th}">${body}</div></div></div><figcaption class="frame-cap">${c}</figcaption></figure>`;
  const q = (cls) =>
    `<div class="k ${cls}">${M.kh('message-circle-question', 'Mira asks', '1 question', '')}<div class="k-q">Which fix should the login redirect take?</div><div class="k-b" style="padding-bottom:8px">${M.optRow('Clear the stale session', 'The smaller change.', true)}${M.optRow('Follow the return address', 'Keeps the session.')}</div><div class="k-f">${M.btn('Send answer', 'p')}<span class="grow"></span>${M.btn('Decline', 'g')}</div></div>`;
  return `<div class="spx">${wrap(420, 'Вариант A · прямая короткая полоска: не доходит до скруглённых углов, концы прямые.', q('need'))}${wrap(420, 'Вариант B · без полоски: внимание несут только цвет значка и заголовка.', q('need nobar'))}${wrap(330, 'Карточка треда с вопросом и блок проекта: цвет проекта — только точка в шапке, цветной линии по краю нет.', `<div style="position:relative;height:196px">${M.ccBlock('Atlas', PC.atlas, '4 threads · 1 working', M.ccCard(CC.a2), 1, 'left:0;top:0;width:290px', '<div class="cc-more">+ 3 more</div>')}</div>`)}</div>`;
};
M.css6c =
  '.k.need.nobar::before{display:none}.k.need.nobar .k-h .t{color:var(--att)}\n.shots5{display:grid;grid-template-columns:repeat(5,minmax(0,1fr));gap:12px;align-items:start}\n@container (max-width:900px){.shots5{grid-template-columns:repeat(2,minmax(0,1fr))}}\n.shots5 figure{margin:0}.shots5 img{width:100%;height:auto;display:block;border-radius:8px;border:1px solid var(--pg-bd)}.shots5 figcaption{font-size:12px;color:var(--pg-mu);margin-top:5px}\n.two{display:grid;grid-template-columns:minmax(0,1fr);gap:26px;margin-top:8px}\n.rule{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:14px 40px;margin-top:14px}\n@container (max-width:800px){.rule{grid-template-columns:minmax(0,1fr)}}\n.rule h3{margin:0 0 3px}.rule p,.rule li{color:var(--pg-mu);font-size:14px}.rule ul{margin:0;padding-left:18px}.rule li{margin:3px 0}\n.ph3{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:24px;margin-top:26px;max-width:1040px}\n@container (max-width:700px){.ph3{grid-template-columns:minmax(0,1fr) minmax(0,1fr)}}\n.tcard.hov{background:var(--bg4)}.tb .r.h>div{white-space:nowrap}';
M.page6 = (pal = 'ink', th = 'dark') =>
  M.page6src(pal, th).replace(
    `${figc(390, 844, M.phone6d(pal, th), 'Телефон: редактор стадий — этапы лентой сверху, один этап на экране')}`,
    `${figc(390, 844, M.phone6d(pal, th), 'Телефон: редактор стадий — этапы лентой сверху, один этап на экране')}
${figc(390, 844, M.phone6e(pal, th), 'Телефон: Statistics — цифры 2 × 2, участники строками')}`,
  );
M.reAv = (html) =>
  html.replace(/<span class="av ([mktrdu]) /g, '<span class="av ak-$1 ');
M.phone6e = (pal, th) =>
  M.phone6(
    pal,
    th,
    'Teams, телефон: вкладка Statistics',
    `${M.pBack('Dev Team', 'Saved', `<span class="ap-ib">${i6('messages-square', 'l')}</span><span class="ap-ib">${i6('ellipsis', 'l')}</span>`)}<div class="ap-pg2" style="padding-top:14px">${M.tabsP(
      'Statistics',
      [
        ['Team', 0],
        ['Memory', 6],
        ['Statistics', 0],
      ],
    )}
<div class="kp"><div><div class="l">Runs</div><div class="v num">38</div><div class="s">9 this week</div></div><div><div class="l">Cost</div><div class="v num">$412</div><div class="s">$10.84 a run</div></div><div><div class="l">Worked</div><div class="v num">61h</div><div class="s">1h 36m a run</div></div><div><div class="l">Outcomes</div><div class="v num">31 <span style="font-size:13px;font-weight:400;color:var(--tx2)">done</span></div><div class="ob"><i style="width:82%;background:var(--ok)"></i><i style="width:13%;background:var(--tx3)"></i><i style="width:5%;background:var(--bad)"></i></div></div></div>
<div class="sub-f" style="font-size:13.5px;gap:6px 16px"><span><b class="num">1,240</b> turns</span><span><b class="num">86%</b> goals achieved</span><span><b class="num">214</b> hand-offs</span></div>
<div><div class="sec-h"><b>By member</b></div><div class="blk">${M.MS.map(([k, n, r, t, c, s, w]) => `<div class="mrow">${M.av6(k, 'lg')}<div class="grow" style="min-width:0"><div class="row"><span class="nm tr">${n}</span><span class="grow"></span><span class="num">${c}</span></div><div class="row" style="margin-top:6px;gap:10px"><div class="shr"><i style="width:${s * 2.6}%"></i></div><span class="rl num" style="white-space:nowrap">${r} runs · ${w}</span></div></div></div>`).join('')}</div></div>
</div>${M.tabs6p}`,
  );
M.page6src = (
  pal = 'ink',
  th = 'dark',
) => `<!doctype html><html lang="ru"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>Редизайн Geniro — шаг 6</title>
<link href="https://fonts.googleapis.com/css2?family=Inter:wght@400;500;600;700&family=JetBrains+Mono:wght@400;500&display=swap" rel="stylesheet">
<script src="https://cdn.jsdelivr.net/npm/lucide@1.52.0/dist/umd/lucide.min.js"></script>
<style>${M.cssPage1}${M.cssBase}${M.cssALayout}${M.cssPal}${M.css1}${M.cssV}${M.css2}${M.css3}${M.css4}${M.css5}${M.css6}${M.css6b}${M.css6c}</style></head><body><div class="pg">
<div class="eyebrow">Редизайн Geniro · шаг 6 из 13</div>
<h1>Teams</h1>
<p class="lead">Библиотека команд и страница команды в том же каркасе, что остальные страницы: шапка 46 px, один левый край, строки вместо россыпи карточек. Сначала — поправка по вашему замечанию к шагу 5, затем десктоп, планшет, телефон и каждое состояние отдельно.</p>
<div class="bar"><div class="seg" role="group" aria-label="Тема макета"><button type="button" data-setth="dark" aria-pressed="true">Тёмная</button><button type="button" data-setth="light" aria-pressed="false">Светлая</button></div></div>

<section style="margin-top:8px"><h2>Поправка: цветные скруглённые края</h2><p class="lead">Вы написали, что не нравятся цветные бордюры, которые идут по скруглению. Правило на весь редизайн: цветная метка никогда не повторяет скруглённый угол. Ниже два способа пометить «нужен ваш ответ» и блок проекта без цветной линии. Выбор — в первом вопросе внизу страницы.</p>
${M.fix6(pal, th)}</section>

<section><h2>Экраны</h2>
<div class="two">
${figc(1280, 800, M.desk6a(pal, th), 'Десктоп 1280 × 800: библиотека. В карточке — кто в команде, сколько запусков, чей это выбор по умолчанию и нужна ли настройка. Данные синтетические.')}
${figc(1280, 800, M.desk6b(pal, th), 'Десктоп: страница команды и открытый участник. Участники — строки одного блока; лист участника разбит на четыре вкладки.')}
</div>
<div class="stage2" style="grid-template-columns:minmax(0,1.62fr) repeat(2,minmax(0,1fr))">
${figc(834, 1112, M.tab6(pal, th), 'Планшет: вкладка Statistics', 'tabf')}
${figc(390, 844, M.phone6b(pal, th), 'Телефон: страница команды')}
${figc(390, 844, M.phone6c(pal, th), 'Телефон: участник на весь экран')}
</div>
<div class="ph3">
${figc(390, 844, M.phone6a(pal, th), 'Телефон: библиотека')}
${figc(390, 844, M.phone6d(pal, th), 'Телефон: редактор стадий — этапы лентой сверху, один этап на экране')}
</div></section>

<section><h2>Что остаётся и что меняется</h2>
<div class="rule">
<div><h3>Остаётся, как вы решали раньше</h3><ul><li>Команда — не холст: библиотека, страница с вкладками Team / Memory / Statistics.</li><li>Одна кнопка «Change with chat» в шапке меняет всю команду разговором.</li><li>Переопределения проекта живут на странице проекта; здесь только «Used by».</li><li>Режим One lead / Relay виден только когда есть стадии.</li><li>Автосохранение, отказ при изменённом файле и «Reload» работают как сейчас.</li></ul></div>
<div><h3>Меняется</h3><ul><li>Участники — строки одного блока вместо крупных карточек и пунктирной плитки «Add member».</li><li>Лист участника — четыре вкладки вместо одной длинной прокрутки из семи групп.</li><li>Состояние сохранения — в шапке рядом с названием; полоса внизу окна уходит.</li><li>Пояснения под заголовками разделов («Who is on the team…») уходят в пустые состояния.</li><li>Statistics: четыре главные цифры и строка второстепенных вместо семи равных плиток.</li><li>Versions: список и разница рядом, в одном окне.</li></ul></div>
</div></section>

<section><h2>Все элементы и состояния</h2><p class="lead">Каждый фрагмент — в натуральную величину.</p>
${M.specs6(pal, th)}</section>

<section><h2>Решения этого шага</h2><p class="lead" style="margin-bottom:16px">Когда закончите — нажмите «Шаг 6 принят» в чате или напишите, что поправить.</p>
<div class="qs"><div>
<fieldset class="q"><legend>1. Метка «нужен ваш ответ» (поправка)</legend>${optc('accent-mark', 'bar', 'A · прямая короткая полоска слева', 'Не доходит до углов, концы прямые.', true)}${optc('accent-mark', 'none', 'B · без полоски', 'Только цвет значка и заголовка.')}${optc('accent-mark', 'other', 'Ни то ни другое — покажи ещё варианты', '')}</fieldset>
<fieldset class="q"><legend>2. Библиотека команд</legend>${optc('tm-library', 'cards', 'Карточки с портретом участников', '', true)}${optc('tm-library', 'rows', 'Строки, как список чатов', 'Плотнее, но без описания.')}</fieldset>
<fieldset class="q"><legend>3. Участники на странице команды</legend>${optc('tm-members', 'rows', 'Строки одного блока', 'Видно роль, модель и размер инструкций каждого.', true)}${optc('tm-members', 'cards', 'Крупные карточки', 'Как сейчас.')}</fieldset>
<fieldset class="q"><legend>4. Лист участника</legend>${optc('tm-sheet', 'tabs', 'Четыре вкладки: Role · Model · Tools · Results', '', true)}${optc('tm-sheet', 'scroll', 'Одна длинная прокрутка', 'Как сейчас.')}</fieldset>
</div><div>
<fieldset class="q"><legend>5. Состояние сохранения</legend>${optc('tm-save', 'header', 'В шапке рядом с названием', '', true)}${optc('tm-save', 'bar', 'Полоса внизу окна', 'Как сейчас.')}</fieldset>
<fieldset class="q"><legend>6. Statistics</legend>${optc('tm-stats', 'hier', 'Четыре главные цифры и строка второстепенных', '', true)}${optc('tm-stats', 'tiles', 'Семь равных плиток', 'Как сейчас.')}</fieldset>
<fieldset class="q"><legend>7. Versions</legend>${optc('tm-versions', 'split', 'Список и разница рядом', '', true)}${optc('tm-versions', 'cards', 'Карточки, разница по нажатию', 'Как сейчас.')}</fieldset>
<fieldset class="q"><legend>8. Что поправить на этих экранах</legend><textarea data-geniro-answer="notes" aria-label="Комментарии к шагу 6" placeholder="Чего не хватает, что мешает…"></textarea></fieldset>
</div></div></section>

<section><h2>Как сейчас</h2><p class="lead" style="margin-bottom:16px">Снимки со стенда на свежем main, десктоп.</p>
<div class="shots5"><figure><img src="${SP}/s6/d-library.png" alt="Сейчас: библиотека команд"><figcaption>Библиотека</figcaption></figure><figure><img src="${SP}/s6/d-team.png" alt="Сейчас: страница команды"><figcaption>Страница команды: карточки участников и пунктирные плитки</figcaption></figure><figure><img src="${SP}/s6/d-member.png" alt="Сейчас: лист участника"><figcaption>Лист участника: семь групп одной прокруткой</figcaption></figure><figure><img src="${SP}/s6/d-stages.png" alt="Сейчас: окно стадий"><figcaption>Окно стадий</figcaption></figure><figure><img src="${SP}/s6/d-stats.png" alt="Сейчас: статистика команды"><figcaption>Statistics: семь равных плиток</figcaption></figure></div></section>

<section><h2>Дальше</h2><p class="lead">Шаг 7 — Tasks: доска, карточка задачи, отчёт и запуск задачи.</p></section>
</div><script>${M.script1}</script></body></html>`;
M.fixHtml = (html) => M.reAv(html).replace(/class="empty"/g, 'class="emp6"');
M.specs6src = (pal, th) => {
  const wrap = (w, c, body, cls = 'sp-pad') =>
    `<figure class="sp" style="flex-basis:${w}px"><div class="fit" data-w="${w}" style="max-width:${w}px"><div style="width:${w}px"><div class="mk sp-b ${cls}" data-dir="a" data-pal="${pal}" data-th="${th}">${body}</div></div></div><figcaption class="frame-cap">${c}</figcaption></figure>`;
  const g = [
    [
      'Библиотека',
      [
        wrap(
          820,
          'Карточка команды: обычная; с предупреждением «нужна настройка»; под курсором появляется меню; длинное название обрезается, цифры остаются.',
          `<div class="tcards" style="grid-template-columns:repeat(2,minmax(0,1fr))">${M.teamCard(M.TEAMS[0])}${M.teamCard(M.TEAMS[1])}${M.teamCard({ ...M.TEAMS[2], hov: true })}${M.teamCard({ avs: ['m', 'k', 't', 'r', 'd'], name: 'A deliberately long team name that has to be cut before the figures', desc: 'A description that also runs long enough to be cut on its second line, so every card in the row keeps one height whatever is written.', meta: '5 members · 12 stages · 204 runs', time: '3 Oct' })}</div>`,
        ),
        wrap(
          400,
          'Пустая библиотека: одна кнопка, без повтора в шапке.',
          `<div class="empty" style="background:var(--bg2);border-radius:12px">${i6('users-round', 'l fa')}<b>No teams yet</b><span>A team is a few agents with roles that call each other. Runs start from Chats.</span><div class="row" style="margin-top:8px">${B6('New team', 'p', 'plus')}${B6('Import', 'g', 'upload')}</div></div>`,
        ),
        wrap(
          400,
          'Удаление: один вопрос — что делать с памятью команды. Чьи переопределения уйдут вместе с ней, сказано словами.',
          M.dlg6(
            360,
            'Delete Dev Team?',
            `<div style="padding:12px 14px;display:flex;flex-direction:column;gap:4px"><div style="font-size:12.5px;color:var(--tx2);padding:0 4px 6px">Its 6 memories:</div><div class="radio-c on"><i class="rad on"></i><div><div style="font-weight:500">Keep them as app memories</div><div style="font-size:12px;color:var(--tx2)">Every agent can still find them.</div></div></div><div class="radio-c"><i class="rad"></i><div><div style="font-weight:500">Delete them with the team</div></div></div><div style="font-size:12px;color:var(--tx3);padding:8px 4px 0">Atlas overrides this team — those overrides go too.</div></div>`,
            `<span class="grow"></span>${B6('Cancel', 'g')}${B6('Delete team', 'd', 'trash-2')}`,
          ),
        ),
      ],
    ],
    [
      'Шапка страницы команды',
      [
        wrap(
          760,
          'Состояние сохранения — рядом с названием, а не в полосе внизу окна: сохранено; сохраняется; автосохранение на паузе, пока чат меняет команду; файл изменён в другом месте.',
          `<div style="display:flex;flex-direction:column;gap:10px">${M.hdState(`<span class="saved">${i6('check', 'xs')}Saved</span>`)}${M.hdState(`<span class="saved"><span class="spin" style="width:10px;height:10px"></span>Saving…</span>`)}${M.hdState(`<span class="saved" style="color:var(--tx2)"><span class="spin" style="width:10px;height:10px"></span>The builder chat is changing this team</span>${B6('Open chat', 'g')}`)}${M.hdState(`<span class="saved" style="color:var(--att)">${i6('triangle-alert', 'xs')}Changed elsewhere — your edits are not saved</span>${B6('Reload', 's')}`)}</div>`,
          'sp-pad',
        ),
        wrap(
          260,
          'Меню команды: те же пять действий, что сейчас.',
          `<div class="mn"><div class="mn-i">${i6('pencil', 's')}<span>Edit name and description</span></div><div class="mn-i">${i6('history', 's')}<span>Versions…</span></div><div class="mn-i">${i6('sparkles', 's')}<span>Analyze &amp; improve…</span></div><div class="mn-i">${i6('download', 's')}<span>Export…</span></div><div class="mn-sep"></div><div class="mn-i" style="color:var(--bad)">${i6('trash-2', 's bad')}<span>Delete team</span></div></div>`,
        ),
        wrap(
          400,
          'Нажатие на «needs setup»: что не так, у кого и кнопка, которая это чинит.',
          `<div class="mn" style="padding:6px"><div style="font-size:12px;color:var(--tx3);padding:4px 8px 6px">2 things to set up</div><div class="mrow" style="padding:8px">${av6('t', 'lg')}<div class="grow" style="min-width:0"><div class="nm tr">Tess · not signed in to cursor</div><div class="rl tr">Can’t start until this CLI is signed in.</div></div>${B6('Sign in', 's')}</div><div class="mrow" style="padding:8px">${av6('m', 'lg')}<div class="grow" style="min-width:0"><div class="nm tr">Mira · MCP server figma not found</div><div class="rl tr">Named in “Only picked”, missing from the profile.</div></div>${B6('Open MCP', 's')}</div></div>`,
        ),
        wrap(
          400,
          'Окно «Edit name and description»: название, описание и сколько агентов работают одновременно.',
          M.dlg6(
            360,
            'Edit team',
            `<div style="padding:14px 18px;display:flex;flex-direction:column;gap:12px"><div><div class="fl">Name</div><div class="inp">Dev Team</div></div><div><div class="fl">Description</div><div class="inp" style="min-height:54px">Manager, two engineers and a reviewer. Plans, builds, reviews and opens the pull request.</div></div><div class="srow"><span class="grow">Limit agents working at once</span><span class="row" style="gap:6px"><span class="pick" style="padding:0 4px;gap:8px">${i6('minus', 'xs fa')}<span class="num">3</span>${i6('plus', 'xs fa')}</span><i class="sw on"></i></span></div></div>`,
            `<span class="grow"></span>${B6('Cancel', 'g')}${B6('Save', 'p')}`,
          ),
        ),
        wrap(
          400,
          '«Used by» — под блоками инструкций: проекты, для которых команда стоит по умолчанию. Переопределения живут на странице проекта.',
          `<div><div class="sec-h"><b>Used by</b><span class="n">2 projects</span></div><div class="blk"><div class="mrow"><i class="l-gd" style="background:#7ba4d8"></i><span class="grow tr">Atlas</span><span class="r">3 overrides${i6('chevron-right', 's')}</span></div><div class="mrow"><i class="l-gd" style="background:#b294d3"></i><span class="grow tr">Geniro app</span><span class="r">as the team is${i6('chevron-right', 's')}</span></div></div></div>`,
        ),
      ],
    ],
    [
      'Участники',
      [
        wrap(
          760,
          'Строки участников: первый получатель сообщения, пул, предупреждение, строка под курсором, длинное имя. Справа — на чём работает и размер инструкций.',
          `<div class="blk">${M.memberRow('m', 'Mira', 'Manager — runs the work and answers the user', 'claude · fable', { first: true, size: '~3.3k' })}${M.memberRow('k', 'Kenji', 'Senior Engineer — makes the change', 'claude · sonnet', { size: '~3.5k', pool: 2 })}${M.memberRow('t', 'Tess', 'QA — writes and runs the tests', 'cursor · gpt-5', { size: '~3.1k', warn: 'Sign in', on: true })}${M.memberRow('d', 'Dmitri-Alexander the Third', 'A role that runs long enough to be cut before the model gives way to it', 'codex · gpt-5-codex', { size: '~12.4k' })}</div><div style="margin-top:6px">${B6('Add member', 'g', 'plus')}</div>`,
        ),
        wrap(
          420,
          'Участник · Role: кто он, что видят другие, что видит только он, и сколько это стоит каждому ходу.',
          M.sheet6('Role', {
            noProb: true,
            short: true,
            st: 'width:420px;border-left:0;border-radius:12px;overflow:hidden',
          }),
          '',
        ),
        wrap(
          420,
          'Участник · Model: те же настройки, что у чипа «кто · модель» в новом чате, и пул.',
          M.sheet6('Model', {
            noProb: true,
            st: 'width:420px;border-left:0;border-radius:12px;overflow:hidden',
          }),
          '',
        ),
        wrap(
          420,
          'Участник · Tools: какие MCP-серверы он загружает; проблема показана на своей строке вместе с кнопкой.',
          M.sheet6('Tools', {
            noProb: true,
            st: 'width:420px;border-left:0;border-radius:12px;overflow:hidden',
          }),
          '',
        ),
        wrap(
          420,
          'Участник · Results: цифры, что дал каждый правленый пункт, и оценки из анализов.',
          M.sheet6('Results', {
            noProb: true,
            st: 'width:420px;border-left:0;border-radius:12px;overflow:hidden',
          }),
          '',
        ),
        wrap(
          260,
          'Меню участника: редкие действия убраны с листа.',
          `<div class="mn"><div class="mn-i">${i6('zap', 's')}<span>Make first-message member</span></div><div class="mn-i">${i6('image', 's')}<span>Change picture…</span></div><div class="mn-i">${i6('copy', 's')}<span>Duplicate</span></div><div class="mn-sep"></div><div class="mn-i" style="color:var(--bad)">${i6('trash-2', 's bad')}<span>Remove member</span></div></div>`,
        ),
      ],
    ],
    [
      'Стадии',
      [
        wrap(
          760,
          'Команда без стадий: одна строка — кто получает первое сообщение и кто ведёт работу.',
          `<div><div class="sec-h"><b>Stages</b><span class="n">optional</span><span class="act">${B6('Add stages', 'g', 'plus')}</span></div><div class="jr"><div class="jn"><div class="t">${i6('zap', 'xs')}First message</div><div class="s">${av6('m')}Mira${i6('chevron-down', 'xs')}</div></div><span style="align-self:center;font-size:12.5px;color:var(--tx2);padding-left:8px">No stages — Mira runs every job and calls the others when needed.</span></div></div>`,
        ),
        wrap(
          760,
          'Со стадиями: лента этапов и режим ведения; нажатие на этап открывает его в редакторе.',
          `<div><div class="sec-h"><b>Stages</b><span class="n">7</span><span class="seg3" style="margin-left:6px"><span>One lead</span><span class="on">Relay</span></span><span class="act">${B6('Edit stages', 'g', 'pencil')}</span></div>${M.journey(2, 4)}</div>`,
        ),
        wrap(
          860,
          'Редактор стадий: слева порядок (перетаскивание), справа один этап. Режим и предпросмотр графа — в нижней строке.',
          M.stagesDlg(),
        ),
      ],
    ],
    [
      'Инструкции команды',
      [
        wrap(
          560,
          'Блок раскрыт: название, кому адресован, текст, размер. Свёрнутые блоки — строки.',
          `<div class="blk" style="padding:12px;display:flex;flex-direction:column;gap:10px"><div class="inp" style="font-weight:500">Review checklist</div><div><div class="fl">For</div><div class="row" style="flex-wrap:wrap;gap:6px"><span class="pick q">Everyone</span><span class="pick">${av6('r')}Rae</span><span class="pick">${av6('m')}Mira</span><span class="pick q">${i6('plus', 'xs')}Add</span></div></div><div class="inp" style="min-height:92px">Read the diff top to bottom; check migrations first.<br>Run the full check yourself — never trust a pasted result.<br>Say what you did not verify.</div><div class="row"><span class="fa num" style="font-size:12px">~640 tokens · carried by 2 members</span><span class="grow"></span>${B6('Delete block', 'd', 'trash-2')}</div></div><div class="blk" style="margin-top:8px"><div class="mrow">${i6('file-text', 's fa')}<div class="grow" style="min-width:0"><div class="nm tr">How we work on payments</div></div><span class="r"><span class="sc">Everyone</span><span class="num">~1.2k</span>${i6('chevron-down', 's')}</span></div></div>`,
        ),
        wrap(
          520,
          'Размер инструкций по участникам и «Fresh session» — с чего начинается новая сессия. Неизмеренное сказано словами, а не нулём.',
          `<div><div class="sec-h"><b>Instruction size</b><span class="n">every turn</span></div><div class="blk">${[
            ['m', 'Mira', '~3.3k', [22, 36, 24, 18]],
            ['k', 'Kenji', '~3.5k', [30, 34, 20, 16]],
            ['t', 'Tess', '~3.1k', [26, 39, 20, 15]],
            ['r', 'Rae', '~2.9k', [14, 62, 8, 16]],
          ]
            .map(
              ([k, n, s, p]) =>
                `<div class="mrow" style="padding:8px 12px">${av6(k)}<span class="tr" style="width:60px">${n}</span><div class="sbar"><i style="width:${p[0]}%;background:var(--tx)"></i><i style="width:${p[1]}%;background:var(--tx2)"></i><i style="width:${p[2]}%;background:var(--tx3)"></i><i style="width:${p[3]}%;background:var(--bg4)"></i></div><span class="num fa" style="width:44px;text-align:right">${s}</span></div>`,
            )
            .join(
              '',
            )}</div><div class="lg" style="margin-top:8px"><span><i style="background:var(--tx)"></i>Own</span><span><i style="background:var(--tx2)"></i>Team blocks</span><span><i style="background:var(--tx3)"></i>Stage</span><span><i style="background:var(--bg4)"></i>Geniro</span></div><div class="sec-h" style="margin-top:18px"><b>Fresh session</b><span class="n">approximate</span></div><div class="blk"><div class="mrow" style="padding:8px 12px">${av6('m')}<span class="grow tr">Mira in Atlas</span><span class="r"><span class="num" style="color:var(--tx)">~21k</span></span></div><div class="mrow" style="padding:8px 12px">${av6('t')}<span class="grow tr">Tess in Atlas</span><span class="r">MCP tools not measured — sign in first</span></div></div></div>`,
        ),
      ],
    ],
    [
      'Память и статистика',
      [
        wrap(
          760,
          'Вкладка Memory: поиск, переключатель уроков и «New memory» в одной строке; записи — строки.',
          M.memTab(false),
          'sp-col',
        ),
        wrap(520, 'Memory без записей.', M.memTab(true), 'sp-col'),
        wrap(
          760,
          'Statistics на десктопе: четыре главные цифры крупно, остальные три — строкой под ними.',
          `${M.kpis()}<div style="height:14px"></div>${M.byMember()}`,
          'sp-col',
        ),
        wrap(
          400,
          'Statistics, когда запусков ещё не было.',
          `<div class="empty">${i6('chart-column', 'l fa')}<b>No runs yet</b><span>Figures appear after this team’s first run.</span></div>`,
          'sp-col',
        ),
      ],
    ],
    [
      'Версии',
      [
        wrap(
          860,
          'Versions: слева список версий с числом запусков и средней ценой, справа — что изменилось словами. «Restore» создаёт новую версию.',
          M.versionsDlg(),
        ),
      ],
    ],
  ];
  return g
    .map(
      ([h, list]) =>
        `<h3 class="sph">${h}</h3><div class="spx">${list.join('')}</div>`,
    )
    .join('');
};
M.css7 =
  '\n.t7-hd{height:46px;flex:none;border-bottom:1px solid var(--line);display:flex;align-items:center;gap:6px;padding:0 14px 0 20px;min-width:0}\n.t7-hd .crumb{margin-right:6px}\n.t7-chip{display:inline-flex;align-items:center;gap:6px;height:28px;padding:0 8px;border-radius:7px;font-size:12.5px;color:var(--tx2);white-space:nowrap;flex:none}\n.t7-chip b{color:var(--tx);font-weight:500}\n.t7-chip.warn{color:var(--att)}\n.t7-bd{flex:1;min-height:0;display:flex;gap:12px;padding:12px 16px 0;overflow:hidden;position:relative}\n.t7-col{width:236px;flex:none;display:flex;flex-direction:column;min-height:0}\n.t7-ch{display:flex;align-items:center;gap:7px;height:30px;padding:0 4px;font-size:12.5px;font-weight:600;flex:none}\n.t7-ch .n{color:var(--tx3);font-weight:400}\n.t7-ch .add{margin-left:auto;color:var(--tx3);width:22px;height:22px;display:grid;place-items:center}\n.t7-cn{font-size:11.5px;color:var(--tx3);display:flex;gap:5px;align-items:center;padding:0 4px 6px;white-space:nowrap}\n.t7-cb{display:flex;flex-direction:column;gap:8px;padding-top:2px}\n.t7-k{background:var(--bg3);border-radius:10px;padding:10px 12px;position:relative;min-width:0}\n.t7-id{font:500 11px/1 var(--mono);color:var(--tx3);white-space:nowrap}\n.t7-tt{font-size:13px;font-weight:500;line-height:1.4;margin-top:7px;display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical;overflow:hidden}\n.t7-ds{font-size:12px;color:var(--tx2);margin-top:3px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}\n.t7-mt{display:flex;flex-wrap:wrap;gap:5px 9px;margin-top:8px;align-items:center;min-height:16px}\n.t7-ft{display:flex;align-items:center;gap:6px;margin-top:9px;font-size:11.5px;color:var(--tx3);min-height:20px}\n.t7-k.sel{background:var(--bg4);box-shadow:0 0 0 1px var(--tx3)}\n.t7-k.fail{background:color-mix(in srgb,var(--bad) 10%,var(--bg3))}\n.t7-k.dim{opacity:.6}\n.t7-k.ask::before{content:"";position:absolute;left:0;top:11px;bottom:11px;width:3px;background:var(--att)}\n.t7-k.drag{box-shadow:0 14px 34px rgba(0,0,0,.4);transform:rotate(1.6deg)}\n.t7-slot{height:72px;border-radius:10px;background:var(--bg3);opacity:.5}\n.t7-lb{display:inline-flex;align-items:center;gap:5px;font-size:11.5px;color:var(--tx2);white-space:nowrap}\n.t7-lb i{width:6px;height:6px;border-radius:50%;display:block;flex:none}\n.t7-lb .ic{width:12px;height:12px}\n.t7-lb.over{color:var(--bad)}\n.t7-st{margin-top:8px;display:flex;align-items:center;gap:7px;font-size:11.5px;color:var(--tx2)}\n.t7-st .bar{flex:1;height:3px;border-radius:2px;background:var(--bg4);overflow:hidden}\n.t7-st .bar i{display:block;height:100%;background:var(--tx2)}\n.t7-fade{position:absolute;right:0;top:0;bottom:0;width:36px;background:linear-gradient(90deg,transparent,var(--bg2));pointer-events:none}\n.t7-sk{border-radius:10px;background:var(--bg3);padding:10px 12px}\n.t7-sk i{display:block;height:8px;border-radius:4px;background:var(--bg4);margin-top:8px}\n.t7-prow{display:flex;align-items:center;gap:10px;min-height:32px;font-size:13px;min-width:0}\n.t7-prow .l{width:84px;flex:none;color:var(--tx2);font-size:12.5px}\n.t7-prow .v{display:flex;align-items:center;gap:6px;flex-wrap:wrap;min-width:0}\n.t7-md{font-size:13px;line-height:1.55}\n.t7-md h4{font-size:13px;font-weight:600;margin:10px 0 3px}.t7-md h4:first-child{margin-top:0}\n.t7-md ul{margin:0;padding-left:18px}.t7-md li{margin:2px 0}\n.t7-md code{font-family:var(--mono);font-size:12px;background:var(--bg4);border-radius:4px;padding:0 4px}\n.t7-fu{flex:none;border-top:1px solid var(--line);padding:10px 12px;display:flex;align-items:center;gap:8px}\n.t7-fu .in{flex:1;height:34px;border-radius:9px;background:var(--bg3);display:flex;align-items:center;padding:0 12px;font-size:13px;color:var(--tx3);min-width:0}\n.t7-send{width:30px;height:30px;border-radius:15px;background:var(--bg4);display:grid;place-items:center;color:var(--tx3);flex:none}\n.t7-pchips{display:flex;gap:6px;overflow:hidden;padding:2px 14px 8px;flex:none}\n.ap-pg2 .t7-tt{font-size:15px}.ap-pg2 .t7-id{font-size:12px}.ap-pg2 .t7-lb{font-size:13px}.ap-pg2 .t7-ft{font-size:13px}.ap-pg2 .t7-st{font-size:13px}\n.ap-pg2 .t7-prow{font-size:15px;min-height:40px}.ap-pg2 .t7-prow .l{font-size:14px;width:92px}.ap-pg2 .t7-md{font-size:15px}.ap-pg2 .t7-md h4{font-size:15px}\n.stp{display:flex;align-items:flex-start;position:relative;padding:0 2px}\n.stp::before{content:"";position:absolute;left:16px;right:16px;top:10px;height:1px;background:var(--line)}\n.stp>div{flex:1;min-width:0;display:flex;flex-direction:column;align-items:center;gap:6px;position:relative;text-align:center}\n.stp .d{width:21px;height:21px;border-radius:11px;background:var(--bg4);font:500 11px/21px var(--sans);color:var(--tx2);box-shadow:0 0 0 4px var(--bg0)}\n.stp .d.e{background:var(--tx);color:var(--bg0);display:grid;place-items:center}\n.stp .t{font-size:12.5px;font-weight:500;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;max-width:100%}\n.sgr .mrow{padding:8px 12px}\n.sgr .no{width:20px;height:20px;border-radius:10px;background:var(--bg4);font:500 11px/20px var(--sans);text-align:center;color:var(--tx2);flex:none}\n.sgr .nx{color:var(--tx3);font-size:12px;white-space:nowrap;display:flex;align-items:center;gap:5px}\n.dm{display:block;cursor:pointer;user-select:none}\n.dm-stage{position:relative;height:190px;border-radius:10px;background:var(--bg2);overflow:hidden;display:flex;gap:8px;padding:10px}\n.dm-c{width:120px;flex:none;display:flex;flex-direction:column;gap:6px}\n.dm-c i{display:block;height:34px;border-radius:7px;background:var(--bg3)}\n.dm-c b{display:block;height:8px;width:60px;border-radius:4px;background:var(--bg4);margin:2px 0 2px 2px}\n.dm-panel{position:absolute;right:0;top:0;bottom:0;width:180px;background:var(--bg1);border-left:1px solid var(--line);transform:translateX(100%);transition:transform .22s cubic-bezier(.2,.8,.2,1);padding:12px;display:flex;flex-direction:column;gap:8px}\n.dm-panel i{display:block;height:8px;border-radius:4px;background:var(--bg4)}\n.dm input:checked~.dm-stage .dm-panel{transform:none}\n.dm-btn{display:inline-flex;margin-top:10px;height:28px;align-items:center;padding:0 12px;border-radius:7px;background:var(--bg4);color:var(--tx);font-size:12.5px;font-weight:500}\n.dm-card{background:var(--bg3);border-radius:10px;padding:10px 12px;position:relative;transition:background .14s ease}\n.dm-card:hover{background:var(--bg4)}\n.dm-card .acts{position:absolute;right:8px;top:7px;display:flex;gap:2px;opacity:0;transition:opacity .14s ease}\n.dm-card:hover .acts{opacity:1}\n@media (prefers-reduced-motion:reduce){.dm-panel,.dm-card,.dm-card .acts{transition:none}}\n.t7-pri{display:inline-flex;align-items:flex-end;gap:1.5px;height:11px;flex:none}.t7-pri i{width:3px;border-radius:1px;background:var(--bg4);display:block}.t7-pri i:nth-child(1){height:5px}.t7-pri i:nth-child(2){height:8px}.t7-pri i:nth-child(3){height:11px}.t7-pri i.on{background:var(--tx2)}.t7-k.sel .t7-pri i:not(.on),.t7-prow .t7-pri i:not(.on){background:var(--line)}';
M.t7lb = (n) =>
  `<span class="t7-lb"><i style="background:${LC[n] || '#8d8a84'}"></i>${n}</span>`;
M.t7pr = (p) =>
  !p
    ? ''
    : p === 'urgent'
      ? `<span class="t7-lb" title="Urgent">${i6('circle-alert', 'bad')}</span>`
      : `<span class="t7-pri" title="${p}">${[1, 2, 3].map((n) => `<i class="${n <= { low: 1, medium: 2, high: 3 }[p] ? 'on' : ''}"></i>`).join('')}</span>`;
M.t7mark = {
  'work':
    '<span class="row" style="gap:5px;font-size:11.5px;color:var(--tx2)"><span class="spin" style="width:10px;height:10px"></span>Working</span>',
  'ask': '<span class="sc att">Question for you</span>',
  'report': '<span class="sc">Report ready</span>',
  'cant':
    '<span class="sc"><i data-lucide="ban" class="ic xs"></i>Can’t start</span>',
  'merged': '<span class="sc ok">Merged</span>',
  'failed': '<span class="sc bad">Failed</span>',
};
M.t7who = (w) =>
  w === 'team'
    ? `<span class="avs" style="--avs-ring:var(--bg3)">${M.av6('m')}${M.av6('k')}${M.av6('t')}</span>Dev Team`
    : w
      ? `${i6('bot', 'xs')}${w}`
      : '';
M.t7k = (o) =>
  `<div class="t7-k ${o.cls || ''}"><div class="row" style="gap:7px"><span class="t7-id">${o.id}</span>${o.proj ? `<span class="t7-lb"><i style="background:${o.pc}"></i>${o.proj}</span>` : ''}<span class="grow"></span>${o.mark ? M.t7mark[o.mark] : ''}</div><div class="t7-tt">${o.t}</div>${o.ds ? `<div class="t7-ds">${o.ds}</div>` : ''}${o.stage ? `<div class="t7-st">${i6('route', 'xs')}<span class="tr">${o.stage[2]}</span><div class="bar"><i style="width:${Math.round((o.stage[0] / o.stage[1]) * 100)}%"></i></div><span class="num">${o.stage[0]}/${o.stage[1]}</span></div>` : ''}<div class="t7-mt">${M.t7pr(o.p)}${(o.l || []).map(M.t7lb).join('')}${o.due ? `<span class="t7-lb ${o.over ? 'over' : ''}">${i6('calendar', 'xs')}${o.due}</span>` : ''}${o.pr ? `<span class="t7-lb" style="font-family:var(--mono)">${i6('git-pull-request', 'xs')}${o.pr}</span>` : ''}</div><div class="t7-ft">${M.t7who(o.who)}<span class="grow"></span><span class="num">${o.time || ''}</span></div></div>`;
M.T7 = {
  'a1': {
    'id': 'ATL-1',
    't': 'Refund flow: partial refunds over $500 need two approvals',
    'p': 'high',
    'l': ['payments', 'admin'],
    'due': 'Dec 2',
    'time': '2d',
  },
  'a2': {
    'id': 'ATL-2',
    't': 'Flaky e2e on Safari',
    'p': 'medium',
    'l': ['tests'],
    'time': '2d',
  },
  'a3': {
    'id': 'ATL-3',
    't': 'Rename “invoice” to “receipt” in emails',
    'l': ['copy'],
    'time': '3d',
  },
  'a4': {
    'id': 'ATL-4',
    't': 'Fix the login redirect loop',
    'p': 'urgent',
    'l': ['bug', 'auth'],
    'due': 'Nov 28',
    'over': true,
    'mark': 'cant',
    'time': '1d',
  },
  'a5': {
    'id': 'ATL-5',
    't': 'Seed script cleanup',
    'p': 'low',
    'l': ['chore'],
    'due': 'Today',
    'who': 'team',
    'time': '5h',
  },
  'a6': {
    'id': 'ATL-6',
    't': 'Export invoices as CSV',
    'p': 'medium',
    'l': ['feature'],
    'stage': [2, 7, 'Build'],
    'mark': 'work',
    'who': 'team',
    'time': '38m',
  },
  'a10': {
    'id': 'ATL-10',
    't': 'Retry failed webhooks with backoff',
    'p': 'high',
    'l': ['infra'],
    'mark': 'ask',
    'cls': 'ask',
    'who': 'claude',
    'time': '6m',
  },
  'a11': {
    'id': 'ATL-11',
    't': 'Dark mode for the admin console',
    'l': ['feature'],
    'mark': 'work',
    'who': 'claude',
    'time': '12m',
  },
  'a7': {
    'id': 'ATL-7',
    't': 'Rate limit the webhook endpoint',
    'p': 'high',
    'l': ['security'],
    'pr': '#482',
    'mark': 'report',
    'who': 'team',
    'time': '1h',
  },
  'a12': {
    'id': 'ATL-12',
    't': 'Audit log for refunds',
    'p': 'medium',
    'l': ['payments'],
    'pr': '#479',
    'stage': [7, 7, 'All stages done'],
    'who': 'team',
    'time': '4h',
  },
  'a8': {
    'id': 'ATL-8',
    't': 'Upgrade the gateway client to v4',
    'p': 'medium',
    'l': ['deps'],
    'pr': '#471',
    'mark': 'merged',
    'who': 'team',
    'time': 'Mon',
  },
  'a9': {
    'id': 'ATL-9',
    't': 'Migrate cron jobs to the queue',
    'p': 'low',
    'l': ['infra'],
    'mark': 'failed',
    'cls': 'fail',
    'who': 'claude',
    'time': 'Tue',
  },
};
M.t7col = (icon, name, n, cards, o = {}) =>
  `<div class="t7-col" ${o.st ? `style="${o.st}"` : ''}><div class="t7-ch">${i6(icon, 's ' + (o.ic || 'fa'))}<span>${name}</span><span class="n num">${n}</span><span class="add">${i6('plus', 's')}</span></div>${o.note ? `<div class="t7-cn">${o.note}</div>` : ''}<div class="t7-cb">${cards}</div></div>`;
M.t7cols = (sel, o = {}) => {
  const K = (k) =>
    M.t7k({
      ...M.T7[k],
      ...(o.proj ? { proj: 'Atlas', pc: '#7ba4d8' } : {}),
      cls: (M.T7[k].cls || '') + (sel === k ? ' sel' : ''),
    });
  return [
    M.t7col('inbox', 'Backlog', 3, K('a1') + K('a2') + K('a3')),
    M.t7col('list', 'To do', 2, K('a4') + K('a5'), {
      note: `${i6('zap', 'xs')}Autopilot starts tasks here`,
    }),
    M.t7col('circle-dot', 'In progress', 3, K('a6') + K('a10') + K('a11')),
    M.t7col('eye', 'In review', 2, K('a7') + K('a12')),
    M.t7col('circle-check', 'Done', 14, K('a8')),
    M.t7col('circle-x', 'Failed', 1, K('a9')),
  ];
};
M.t7Head = (o = {}) =>
  `<div class="t7-hd"><span class="crumb">${o.all ? 'All projects' : 'Atlas'}${i6('chevron-down', 'xs')}</span>${o.all ? '' : `<span class="t7-chip"><span class="avs" style="--avs-ring:var(--bg2)">${M.av6('m')}${M.av6('k')}</span><b>Dev Team</b>${i6('chevron-down', 'xs fa')}</span>`}${o.narrow ? '' : `<span class="t7-chip">${i6('zap', 's')}Autopilot · <b>To do</b>${i6('chevron-down', 'xs fa')}</span>`}<span class="t7-chip"><span class="spin" style="width:10px;height:10px"></span><b class="num">2</b> running</span><span class="grow"></span>${o.narrow ? `<span class="a-ib">${i6('tag')}</span>` : B6('Labels', 'g', 'tag')}${B6('New task', 'p', 'plus')}</div>`;
M.rail7 = () => M.rail6('square-kanban');
M.t7ptabs = (on, hasRes = true) =>
  `<div class="row" style="gap:2px;padding:0 12px 10px 14px;border-bottom:1px solid var(--line);flex:none"><span class="ins-tab ${on === 'Task' ? 'on' : ''}">Task</span><span class="ins-tab ${on === 'Result' ? 'on' : ''}">Result${hasRes ? ' <span class="n num">1</span>' : ''}</span></div>`;
M.t7phead = (o) =>
  `<div class="sht-h" style="padding:10px 10px 0 16px;gap:8px"><span style="font:500 12px/1 var(--mono);color:var(--tx3)">${o.id}</span>${stChip(o.sIcon, o.status)}<span class="grow"></span>${o.action || ''}<span class="a-ib">${i6('ellipsis')}</span>${o.noClose ? '' : `<span class="a-ib">${i6('x')}</span>`}</div><div style="padding:8px 16px 12px;flex:none"><div style="font-size:16px;font-weight:600;line-height:1.35">${o.t}</div><div style="font-size:12px;color:var(--tx3);margin-top:4px">${o.sub}</div></div>`;
M.t7props = (o = {}) =>
  `<div class="blk" style="padding:4px 12px"><div class="t7-prow"><span class="l">Priority</span><span class="v">${M.t7pr(o.p || 'low')}${{ urgent: 'Urgent', high: 'High', medium: 'Medium', low: 'Low' }[o.p || 'low']}${i6('chevron-down', 'xs fa')}</span></div><div class="t7-prow"><span class="l">Due</span><span class="v">${o.due || '<span class="fa">No due date</span>'}${i6('calendar', 'xs fa')}</span></div><div class="t7-prow"><span class="l">Labels</span><span class="v">${(o.l || ['chore']).map(M.t7lb).join('')}<span class="t7-lb fa">${i6('plus', 'xs')}Label</span></span></div><div class="t7-prow"><span class="l">Files</span><span class="v">${o.files ? `<span class="t7-lb">${i6('paperclip', 'xs')}seed-notes.md</span>` : ''}<span class="t7-lb fa">${i6('plus', 'xs')}Attach</span></span></div></div>`;
M.t7runs = (o = {}) =>
  `<div><div class="sec-h"><b>Runs as</b><span class="n">${o.own ? 'set on this task' : 'from the project'}</span></div><div class="blk" style="padding:4px 12px"><div class="t7-prow"><span class="l">Agent</span><span class="v">${o.none ? `<span class="att">Choose an agent or team</span>` : `<span class="avs" style="--avs-ring:var(--bg3)">${M.av6('m')}${M.av6('k')}</span>Dev Team`}${i6('chevron-down', 'xs fa')}</span></div><div class="t7-prow"><span class="l">Folder</span><span class="v"><span class="tr" style="font-family:var(--mono);font-size:12px">~/code/atlas</span>${i6('chevron-down', 'xs fa')}</span></div></div></div>`;
M.t7desc = (txt) =>
  `<div><div class="sec-h"><b>Description</b><span class="act">${B6('Edit', 'g', 'pencil')}</span></div><div class="inp t7-md" style="padding:10px 12px">${txt}</div></div>`;
M.t7pr1 = (n, t, st, cls = '') =>
  `<div class="mrow" style="padding:8px 12px">${i6('git-pull-request', 's ' + cls)}<div class="grow" style="min-width:0"><div class="tr"><span style="font-family:var(--mono);font-size:12px;color:var(--tx2)">${n}</span> ${t}</div></div><span class="r">${st}${i6('arrow-up-right', 's')}</span></div>`;
M.t7report = () =>
  `<div><div class="sec-h"><b>Report</b><span class="n">1h ago</span></div><div class="t7-md" style="background:var(--bg3);border-radius:10px;padding:12px 14px"><h4>What changed</h4><ul><li>Per-merchant token bucket on <code>POST /webhooks</code></li><li>429 with <code>Retry-After</code></li></ul><h4>Verified</h4><ul><li>14 new unit tests pass</li><li>Load test: 2k rps for 5 min, no 5xx</li></ul><h4>Left undone</h4><ul><li>Dashboard panel for throttled merchants</li></ul></div></div>`;
M.t7fu = (ph, off) =>
  `<div class="t7-fu"><div class="in"><span class="tr">${ph}</span></div><span class="t7-send" ${off ? 'style="opacity:.5"' : ''}>${i6('arrow-up', 's')}</span></div>`;
M.t7panel = (kind, o = {}) => {
  const st = `class="sht" style="${o.st || ''}"`;
  if (kind === 'result')
    return `<div ${st}>${M.t7phead({ id: 'ATL-7', sIcon: 'eye', status: 'In review', t: 'Rate limit the webhook endpoint', sub: 'Dev Team · worked 42m · $3.18', action: B6('Open thread', 's', 'message-square'), ...o })}${M.t7ptabs('Result')}<div class="sht-b"><div><div class="sec-h"><b>Pull requests</b></div><div class="blk">${M.t7pr1('#482', 'Rate limit POST /webhooks per merchant', 'Open · checks pass', 'ok')}</div></div>${M.t7report()}</div>${M.t7fu('Ask for a change, or say what to do next…')}</div>`;
  if (kind === 'task')
    return `<div ${st}>${M.t7phead({ id: 'ATL-5', sIcon: 'list', status: 'To do', t: 'Seed script cleanup', sub: 'Created 5h ago · updated 2h ago', action: B6('Run task', 'p', 'play'), ...o })}${M.t7ptabs('Task', false)}<div class="sht-b">${M.t7desc('Use the scratch prefix for every seeded row; never truncate a table.<ul><li>keep ids stable between runs</li><li>one command, no flags</li></ul>')}${M.t7props({ p: 'low', due: 'Today', l: ['chore'], files: true })}${M.t7runs()}</div></div>`;
  if (kind === 'working')
    return `<div ${st}>${M.t7phead({ id: 'ATL-6', sIcon: 'circle-dot', status: 'In progress', t: 'Export invoices as CSV', sub: 'Dev Team · working 38m · $1.92', action: B6('Follow the agent', 's', 'message-square'), ...o })}${M.t7ptabs('Result', false)}<div class="sht-b"><div class="bnr"><span class="spin"></span><span class="grow">An agent is working this task in its own worktree.</span></div><div><div class="sec-h"><b>Stage</b><span class="n">2 of 7</span></div><div class="blk" style="padding:10px 12px"><div class="row" style="font-size:13px">${i6('route', 's fa')}<span class="grow">Build</span><span class="avs" style="--avs-ring:var(--bg3)">${M.av6('k')}${M.av6('t')}</span></div><div class="t7-st" style="margin-top:8px"><div class="bar"><i style="width:28%"></i></div></div></div></div><div><div class="sec-h"><b>Report</b></div><div class="fa" style="font-size:12.5px">The report appears here when the agent finishes.</div></div></div>${M.t7fu('You can follow up when the agent stops', true)}</div>`;
  return `<div ${st}>${M.t7phead({ id: 'ATL-9', sIcon: 'circle-x', status: 'Failed', t: 'Migrate cron jobs to the queue', sub: 'claude · worked 9m · $0.61', action: B6('Open thread', 's', 'message-square'), ...o })}${M.t7ptabs('Result')}<div class="sht-b"><div style="background:color-mix(in srgb,var(--bad) 10%,var(--bg3));border-radius:10px;padding:12px 14px;font-size:13px;line-height:1.5"><div class="row" style="gap:7px;font-weight:600;margin-bottom:4px">${i6('circle-x', 's bad')}Failed</div>The agent stopped before it finished, and left no report. Open its thread to see where it stopped.</div></div>${M.t7fu('Say what to do next…')}</div>`;
};
M.t7newDlg = (w = 540) =>
  M.dlg6(
    w,
    'New task',
    `<div style="padding:14px 18px;display:flex;flex-direction:column;gap:12px"><div style="font-size:17px;font-weight:600;color:var(--tx3)">Task title</div><div class="inp ph" style="min-height:110px;background:transparent;padding:0">What should the agent do? Paste a screenshot or a file to reference it.</div><div class="row" style="flex-wrap:wrap;gap:6px">${stChip('inbox', 'Backlog')}<span class="pick q">${i6('signal-medium', 'xs')}Priority</span><span class="pick q">${i6('calendar', 'xs')}Due</span><span class="pick q">${i6('tag', 'xs')}Labels</span><span class="pick q">${i6('paperclip', 'xs')}Attach</span></div><div class="row" style="flex-wrap:wrap;gap:6px;font-size:12.5px;color:var(--tx2)">Runs as<span class="pick"><span class="avs" style="--avs-ring:var(--bg3)">${M.av6('m')}${M.av6('k')}</span>Dev Team${i6('chevron-down', 'xs fa')}</span>in<span class="pick" style="padding-left:9px;font-family:var(--mono);font-size:12px">~/code/atlas${i6('chevron-down', 'xs fa')}</span><span class="fa">from the project</span></div></div>`,
    `<span class="t7-lb"><i style="background:#7ba4d8"></i>Atlas</span><span class="grow"></span>${B6('Cancel', 'g')}${B6('Add task', 'p')}`,
  );
M.t7runDlg = () =>
  M.dlg6(
    400,
    'Run task',
    `<div style="padding:14px 18px;display:flex;flex-direction:column;gap:12px"><div><div style="font:500 11.5px/1 var(--mono);color:var(--tx3)">ATL-5</div><div style="font-size:14px;font-weight:600;margin-top:5px">Seed script cleanup</div><div class="row" style="margin-top:8px;font-size:12.5px;color:var(--tx2);gap:6px"><span class="avs" style="--avs-ring:var(--bg2)">${M.av6('m')}${M.av6('k')}</span>Dev Team · <span style="font-family:var(--mono);font-size:12px">~/code/atlas</span> · its own worktree</div></div><div><div class="fl">Anything to add?<span class="h">optional</span></div><div class="inp ph" style="min-height:64px">Instructions for this run</div></div></div>`,
    `<span class="grow"></span>${B6('Cancel', 'g')}${B6('Run task', 'p', 'play')}`,
  );
M.desk7 = (pal, th, label, inner) =>
  `<div class="mk desk" data-dir="a" data-pal="${pal}" data-th="${th}" role="img" aria-label="${label}">${M.titleBar}<div class="a-body">${M.rail7()}${inner}</div></div>`;
M.desk7a = (pal, th) =>
  M.desk7(
    pal,
    th,
    'Tasks, десктоп: доска проекта',
    `<div class="pg-main">${M.t7Head()}<div class="t7-bd">${M.t7cols('').join('')}<div class="t7-fade"></div></div></div>`,
  );
M.desk7b = (pal, th) =>
  M.desk7(
    pal,
    th,
    'Tasks, десктоп: открыта задача с отчётом',
    `<div class="pg-main">${M.t7Head()}<div class="t7-bd">${M.t7cols('a7').slice(1).join('')}<div class="t7-fade"></div></div></div>${M.t7panel('result')}`,
  );
M.tab7 = (pal, th) =>
  `<div class="mk tab" data-dir="a" data-pal="${pal}" data-th="${th}" role="img" aria-label="Tasks, планшет: новая задача поверх доски"><div class="tab-sb"><span>9:41</span><span class="row" style="gap:5px">${i6('wifi', 's')}${i6('battery-full')}</span></div><div class="a-body">${M.rail7()}<div class="pg-main" style="border-radius:12px 0 0 0">${M.t7Head({ narrow: true })}<div class="t7-bd">${M.t7cols('').join('')}<div class="t7-fade"></div></div></div></div><div class="scrim" style="top:26px"></div><div style="position:absolute;left:0;right:0;top:230px;display:flex;justify-content:center;z-index:3">${M.t7newDlg(560)}</div></div>`;
M.tabs7p =
  '<div class="ap-tabs"><div class="ap-tab "><i data-lucide="message-square" class="ic "></i><span>Chats</span><span class="a-badge">3</span></div><div class="ap-tab "><i data-lucide="radio-tower" class="ic "></i><span>Command</span></div><div class="ap-tab on"><i data-lucide="square-kanban" class="ic "></i><span>Tasks</span></div><div class="ap-tab "><i data-lucide="users-round" class="ic "></i><span>Teams</span></div><div class="ap-tab "><i data-lucide="ellipsis" class="ic "></i><span>More</span></div></div><div style="background:var(--bg1)"><div class="home"><i></i></div></div>';
M.phone7a = (pal, th) =>
  M.phone6(
    pal,
    th,
    'Tasks, телефон: одна колонка и статусы сверху',
    `<div class="ap-h"><span class="ttl">Atlas</span>${i6('chevron-down', 's fa')}<span class="grow"></span><span class="ap-ib">${i6('zap', 'l')}</span><span class="ap-ib" style="background:var(--ac);color:var(--ac-ink)">${i6('plus', 'l')}</span></div><div class="ap-qf">${[
      ['Backlog', 3],
      ['To do', 2],
      ['In progress', 3],
      ['In review', 2],
      ['Done', 14],
    ]
      .map(
        ([t, n]) =>
          `<span class="l-q ${t === 'In progress' ? 'on' : ''}">${t} <span class="n num">${n}</span></span>`,
      )
      .join(
        '',
      )}</div><div class="ap-pg2" style="gap:10px;padding-top:6px"><div class="row" style="font-size:13px;color:var(--tx2);gap:6px"><span class="spin" style="width:10px;height:10px"></span>2 running<span class="fa">·</span>${i6('zap', 'xs')}Autopilot starts from To do</div>${['a6', 'a10', 'a11'].map((k) => M.t7k(M.T7[k])).join('')}</div>${M.tabs7p}`,
  );
M.phone7b = (pal, th) =>
  M.phone6(
    pal,
    th,
    'Tasks, телефон: задача, вкладка Result',
    `${M.pBack('ATL-7', 'In review', `<span class="ap-ib">${i6('message-square', 'l')}</span><span class="ap-ib">${i6('ellipsis', 'l')}</span>`)}<div style="padding:14px 16px 10px;flex:none"><div style="font-size:19px;font-weight:600;line-height:1.3">Rate limit the webhook endpoint</div><div style="font-size:13.5px;color:var(--tx2);margin-top:5px">Dev Team · worked 42m · $3.18</div></div><div class="row" style="gap:2px;padding:0 12px 10px;border-bottom:1px solid var(--line);flex:none"><span class="ins-tab" style="height:32px;font-size:14px;padding:0 12px">Task</span><span class="ins-tab on" style="height:32px;font-size:14px;padding:0 12px">Result <span class="n num">1</span></span></div><div class="ap-pg2" style="padding-top:14px;gap:14px"><div class="blk">${M.t7pr1('#482', 'Rate limit POST /webhooks', 'Open', 'ok')}</div>${M.t7report()}</div><div style="background:var(--bg2)">${M.t7fu('Ask for a change…')}${M.homeBar}</div>`,
  );
M.phone7c = (pal, th) =>
  M.phone6(
    pal,
    th,
    'Tasks, телефон: задача, вкладка Task',
    `${M.pBack('ATL-5', 'To do', `<span class="ap-ib">${i6('ellipsis', 'l')}</span>`)}<div style="padding:14px 16px 10px;flex:none"><div style="font-size:19px;font-weight:600;line-height:1.3">Seed script cleanup</div><div style="font-size:13.5px;color:var(--tx2);margin-top:5px">Created 5h ago · updated 2h ago</div></div><div class="row" style="gap:2px;padding:0 12px 10px;border-bottom:1px solid var(--line);flex:none"><span class="ins-tab on" style="height:32px;font-size:14px;padding:0 12px">Task</span><span class="ins-tab" style="height:32px;font-size:14px;padding:0 12px">Result</span></div><div class="ap-pg2" style="padding-top:14px;gap:14px"><div class="inp t7-md" style="padding:10px 12px">Use the scratch prefix for every seeded row; never truncate a table.<ul><li>keep ids stable between runs</li><li>one command, no flags</li></ul></div>${M.t7props({ p: 'low', due: 'Today', l: ['chore'], files: true })}${M.t7runs()}</div><div style="background:var(--bg2);padding:10px 14px 0;border-top:1px solid var(--line)"><span class="btn p" style="width:100%;height:44px;justify-content:center;font-size:15px;border-radius:12px">${i6('play', 's')}Run task</span>${M.homeBar}</div>`,
  );
M.phone7d = (pal, th) =>
  M.phone6(
    pal,
    th,
    'Tasks, телефон: новая задача',
    `<div class="ap-th"><span class="ap-ib">${i6('x', 'l')}</span><div class="grow" style="min-width:0"><div class="t tr">New task</div><div class="s"><span class="tr">Atlas</span></div></div>${B6('Add', 'p', '', '')}</div><div class="ap-pg2" style="padding-top:16px;gap:14px"><div style="font-size:20px;font-weight:600;color:var(--tx3)">Task title</div><div class="ph" style="font-size:15px;line-height:1.5;color:var(--tx3);min-height:150px">What should the agent do? Paste a screenshot or a file to reference it.</div><div class="row" style="flex-wrap:wrap;gap:6px">${stChip('inbox', 'Backlog')}<span class="pick q">${i6('signal-medium', 'xs')}Priority</span><span class="pick q">${i6('calendar', 'xs')}Due</span><span class="pick q">${i6('tag', 'xs')}Labels</span><span class="pick q">${i6('paperclip', 'xs')}Attach</span></div>${M.t7runs()}</div><div style="background:var(--bg2)">${M.homeBar}</div>`,
  );
M.stgRows = () =>
  `<div>${stgHead}<div class="blk sgr"><div class="mrow">${i6('zap', 's fa')}<span style="width:96px;flex:none;font-weight:500">First message</span><span class="row" style="gap:6px;width:150px;flex:none">${M.av6('m')}Mira</span><span class="grow tr rl">Receives what the user writes and starts the run</span><span class="nx">${i6('arrow-right', 'xs')}1 Plan</span></div>${SG.map(([n, t, who, goal, nx]) => `<div class="mrow"><span class="no">${n}</span><span style="width:92px;flex:none;font-weight:500">${t}</span><span class="row" style="gap:6px;width:150px;flex:none"><span class="avs" style="--avs-ring:var(--bg3)">${who.map((k) => M.av6(k)).join('')}</span><span class="tr">${who.map((k) => NM[k]).join(', ')}</span></span><span class="grow tr rl">${goal}</span><span class="nx">${nx === '—' ? 'ends the run' : i6('arrow-right', 'xs') + nx}</span></div>`).join('')}</div></div>`;
M.stgStep = () =>
  `<div>${stgHead}<div style="padding:14px 0 4px"><div class="stp"><div><span class="d e">${i6('zap', 'xs')}</span><span class="t">First message</span><span class="avs" style="--avs-ring:var(--bg0)">${M.av6('m')}</span></div>${SG.map(([n, t, who]) => `<div><span class="d">${n}</span><span class="t">${t}</span><span class="avs" style="--avs-ring:var(--bg0)">${who.map((k) => M.av6(k)).join('')}</span></div>`).join('')}</div></div></div>`;
M.fix7 = (pal, th) => {
  const w = wrap7(pal, th);
  return `<div class="spx">${w(860, 'Вариант A · строки одного блока, как участники: все семь этапов видны, у каждого — кто отвечает, цель и куда идёт дальше. Ни рамок, ни стрелок между плитками.', M.stgRows())}${w(860, 'Вариант B · линия шагов: без плиток, номера на одной тонкой линии, под ними название и ответственные. Цель и переходы — в редакторе.', M.stgStep())}</div>`;
};
M.motion7 = (pal, th) => {
  const w = wrap7(pal, th);
  return `<div class="spx">${w(300, 'Наведите на карточку: действия проявляются на своём месте, карточка не меняет размер.', `<div class="dm-card"><div class="row" style="gap:7px"><span style="font:500 11px/1 var(--mono);color:var(--tx3)">ATL-2</span></div><div style="font-size:13px;font-weight:500;margin-top:7px">Flaky e2e on Safari</div><div class="row" style="margin-top:8px;gap:9px">${M.t7pr('medium')}${M.t7lb('tests')}</div><span class="acts"><span class="q-ib">${i6('play', 's')}</span><span class="q-ib">${i6('ellipsis', 's')}</span></span></div>`)}${w(420, 'Нажмите кнопку: панель выезжает за 220 мс, колонки не меняют ширину и карточки не перестраиваются.', `<label class="dm"><input type="checkbox" hidden><div class="dm-stage">${[3, 2, 4].map((n) => `<div class="dm-c"><b></b>${'<i></i>'.repeat(n)}</div>`).join('')}<div class="dm-panel"><i style="width:60%"></i><i></i><i style="width:80%"></i><i style="width:40%"></i></div></div><span class="dm-btn">Открыть / закрыть панель</span></label>`)}</div>`;
};
M.specs7 = (pal, th) => {
  const w = wrap7(pal, th);
  const K = (k, x = {}) => M.t7k({ ...M.T7[k], ...x });
  const hd = (inner) =>
    `<div class="t7-hd" style="background:var(--bg2);border-bottom:0;border-radius:8px">${inner}</div>`;
  const g = [
    [
      'Карточка задачи',
      [
        w(
          776,
          'Двенадцать состояний: в покое; просрочена и не может стартовать; агент работает и идёт по стадиям; ждёт вашего ответа; отчёт готов; все стадии пройдены; слито; провалена; выбрана; на общей доске с проектом; длинный заголовок и много меток; перетаскивание и место, куда она встанет.',
          `<div style="display:grid;grid-template-columns:repeat(3,236px);gap:10px 14px;align-items:start">${K('a1')}${K('a4')}${K('a6')}${K('a10')}${K('a7')}${K('a12')}${K('a8')}${K('a9')}${K('a2', { cls: 'sel' })}${K('a5', { proj: 'Atlas', pc: '#7ba4d8' })}${K('a3', { t: 'A deliberately long task title that has to be cut on its second line whatever is written', l: ['payments', 'admin', 'security'], p: 'high', due: 'Dec 14', pr: '#501' })}<div><div class="t7-slot"></div><div style="margin:-52px 0 0 14px">${K('a2', { cls: 'drag' })}</div></div></div>`,
        ),
      ],
    ],
    [
      'Колонка и шапка доски',
      [
        w(
          776,
          'Колонки: приёмная колонка autopilot с задачей, которая не может стартовать; пустая колонка как цель перетаскивания; длинная колонка с догрузкой.',
          `<div style="display:flex;gap:14px;align-items:flex-start">${M.t7col('list', 'To do', 2, K('a4') + K('a5'), { note: `${i6('zap', 'xs')}Autopilot starts tasks here` })}${M.t7col('eye', 'In review', 0, `<div class="t7-slot" style="display:grid;place-items:center;font-size:12px;color:var(--tx2);opacity:1;background:transparent;box-shadow:inset 0 0 0 1px var(--line)">Drop here</div>`)}${M.t7col('circle-check', 'Done', 34, K('a8') + `<div class="row" style="justify-content:center;padding-top:2px">${B6('Load 20 more', 'g')}</div>`)}</div>`,
        ),
        w(
          776,
          'Шапка: доска проекта; все проекты (чип показывает только остановленный autopilot); autopilot остановлен после сбоев; ждёт лимита; у проекта не выбран исполнитель.',
          `<div style="display:flex;flex-direction:column;gap:8px">${hd(`<span class="crumb">Atlas${i6('chevron-down', 'xs')}</span><span class="t7-chip"><span class="avs" style="--avs-ring:var(--bg2)">${M.av6('m')}${M.av6('k')}</span><b>Dev Team</b>${i6('chevron-down', 'xs fa')}</span><span class="t7-chip">${i6('zap', 's')}Autopilot · <b>To do</b>${i6('chevron-down', 'xs fa')}</span><span class="t7-chip"><span class="spin" style="width:10px;height:10px"></span><b class="num">2</b> running</span><span class="grow"></span>${B6('Labels', 'g', 'tag')}${B6('New task', 'p', 'plus')}`)}${hd(`<span class="crumb">All projects${i6('chevron-down', 'xs')}</span><span class="t7-chip warn">${i6('zap', 's')}Docs site · autopilot stopped${i6('chevron-down', 'xs')}</span><span class="t7-chip"><span class="spin" style="width:10px;height:10px"></span><b class="num">3</b> running</span><span class="grow"></span>${B6('Labels', 'g', 'tag')}`)}${hd(`<span class="crumb">Atlas${i6('chevron-down', 'xs')}</span><span class="t7-chip"><span class="avs" style="--avs-ring:var(--bg2)">${M.av6('m')}${M.av6('k')}</span><b>Dev Team</b>${i6('chevron-down', 'xs fa')}</span><span class="t7-chip warn">${i6('zap', 's')}Autopilot stopped${i6('chevron-down', 'xs')}</span><span class="grow"></span>${B6('Labels', 'g', 'tag')}${B6('New task', 'p', 'plus')}`)}${hd(`<span class="crumb">Atlas${i6('chevron-down', 'xs')}</span><span class="t7-chip"><span class="avs" style="--avs-ring:var(--bg2)">${M.av6('m')}${M.av6('k')}</span><b>Dev Team</b>${i6('chevron-down', 'xs fa')}</span><span class="t7-chip">${i6('zap', 's')}Autopilot waits · <b class="num">14:30</b>${i6('chevron-down', 'xs fa')}</span><span class="grow"></span>${B6('Labels', 'g', 'tag')}${B6('New task', 'p', 'plus')}`)}${hd(`<span class="crumb">Docs site${i6('chevron-down', 'xs')}</span><span class="t7-chip warn">${i6('bot', 's')}Choose who runs tasks${i6('chevron-down', 'xs')}</span><span class="t7-chip">${i6('zap', 's')}Autopilot off${i6('chevron-down', 'xs fa')}</span><span class="grow"></span>${B6('Labels', 'g', 'tag')}${B6('New task', 'p', 'plus')}`)}</div>`,
        ),
        w(
          280,
          'Выбор проекта: все проекты, проекты с папкой, страница проекта и новый проект.',
          `<div class="mn"><div class="mn-i">${i6('layout-grid', 's')}<span>All projects</span></div><div class="mn-sep"></div><div class="mn-i on"><i class="l-gd" style="background:#7ba4d8"></i><span>Atlas</span><span class="r">~/code/atlas${i6('check', 's')}</span></div><div class="mn-i"><i class="l-gd" style="background:#b294d3"></i><span>Docs site</span><span class="r">~/code/docs</span></div><div class="mn-sep"></div><div class="mn-i">${i6('arrow-up-right', 's')}<span>Open project page</span></div><div class="mn-i">${i6('plus', 's')}<span>New project…</span></div></div>`,
        ),
        w(
          340,
          'Кто выполняет задачи проекта: один выбор; задача может назвать своего исполнителя.',
          `<div class="mn" style="padding:12px 14px"><div style="font-weight:600">Runs as</div><div class="rl" style="font-size:12px;color:var(--tx2);margin:2px 0 10px">What every task here runs as, unless the task says otherwise.</div><div class="blk" style="padding:4px 12px;background:var(--bg4)"><div class="t7-prow"><span class="l">Agent</span><span class="v"><span class="avs" style="--avs-ring:var(--bg4)">${M.av6('m')}${M.av6('k')}</span>Dev Team${i6('chevron-down', 'xs fa')}</span></div><div class="t7-prow"><span class="l">Folder</span><span class="v"><span style="font-family:var(--mono);font-size:12px">~/code/atlas</span></span></div></div></div>`,
        ),
        w(
          340,
          'Autopilot включён: откуда берёт задачи, сколько запускает сразу, и что не может стартовать — с кнопкой, которая это чинит.',
          `<div class="mn" style="padding:12px 14px"><div class="row"><span style="font-weight:600" class="grow">Autopilot</span><i class="sw on"></i></div><div class="blk" style="padding:4px 12px;background:var(--bg4);margin-top:10px"><div class="t7-prow"><span class="l" style="width:110px">Intake column</span><span class="v">To do${i6('chevron-down', 'xs fa')}</span></div><div class="t7-prow"><span class="l" style="width:110px">Runs at once</span><span class="v"><span class="pick" style="padding:0 4px;gap:8px;background:var(--bg3)">${i6('minus', 'xs fa')}<span class="num">2</span>${i6('plus', 'xs fa')}</span></span></div></div><div style="font-size:12px;color:var(--tx3);margin:12px 0 4px">1 task cannot start</div><div class="row" style="font-size:12.5px;gap:8px"><div class="grow" style="min-width:0"><div class="tr" style="font-weight:500">Fix the login redirect loop</div><div class="tr" style="color:var(--tx2)">No agent or team on the task or the project</div></div>${B6('Choose', 's')}</div></div>`,
        ),
        w(
          340,
          'Autopilot остановлен и autopilot ждёт лимита: причина словами и одна кнопка.',
          `<div style="display:flex;flex-direction:column;gap:10px"><div class="mn" style="padding:12px 14px"><div class="row"><span style="font-weight:600" class="grow">Autopilot stopped</span><i class="sw"></i></div><div style="font-size:12.5px;color:var(--tx2);margin:6px 0 10px;line-height:1.45">Three runs in a row failed, so it starts nothing new. Your tasks are untouched.</div>${B6('Start it again', 's', 'play')}</div><div class="mn" style="padding:12px 14px"><div class="row"><span style="font-weight:600" class="grow">Autopilot waits</span><i class="sw on"></i></div><div style="font-size:12.5px;color:var(--tx2);margin:6px 0 10px;line-height:1.45">It hit your usage limit and goes on by itself at <span class="num" style="color:var(--tx)">14:30</span>.</div>${B6('Start it now', 's', 'play')}</div></div>`,
        ),
      ],
    ],
    [
      'Панель задачи',
      [
        w(
          420,
          'Вкладка Task: описание, свойства и кто выполняет. Главная кнопка — «Run task».',
          M.t7panel('task', {
            st: 'width:420px;border-left:0;border-radius:12px;overflow:hidden',
          }),
          '',
        ),
        w(
          420,
          'Вкладка Result: pull request, отчёт агента и поле для продолжения — не выходя из карточки.',
          M.t7panel('result', {
            st: 'width:420px;border-left:0;border-radius:12px;overflow:hidden',
          }),
          '',
        ),
        w(
          420,
          'Агент работает: кнопка ведёт в его тред, видна стадия; поле продолжения ждёт, пока он остановится.',
          M.t7panel('working', {
            st: 'width:420px;border-left:0;border-radius:12px;overflow:hidden',
          }),
          '',
        ),
        w(
          420,
          'Провал без отчёта: сказано, что случилось, и можно сразу написать, что делать дальше.',
          M.t7panel('failed', {
            st: 'width:420px;border-left:0;border-radius:12px;overflow:hidden',
          }),
          '',
        ),
        w(
          240,
          'Меню панели.',
          `<div class="mn"><div class="mn-i">${i6('maximize-2', 's')}<span>Open in a popup</span></div><div class="mn-sep"></div><div class="mn-i" style="color:var(--bad)">${i6('trash-2', 's bad')}<span>Delete task</span></div></div>`,
        ),
      ],
    ],
    [
      'Окна',
      [
        w(
          580,
          'Новая задача: сначала заголовок и текст, свойства — чипами под ними, как в новом чате. Исполнитель и папка взяты из проекта.',
          M.t7newDlg(540),
        ),
        w(
          440,
          'Запуск: кто, где, и что добавить к задаче на этот запуск.',
          M.t7runDlg(),
        ),
        w(
          400,
          'Удаление задачи.',
          M.dlg6(
            360,
            'Delete this task?',
            `<div style="padding:14px 18px;font-size:13px;line-height:1.5;color:var(--tx2)"><span style="color:var(--tx);font-weight:500">ATL-3 · Rename “invoice” to “receipt” in emails</span><br>The card and its files’ links go. A thread it was worked in stays in Chats.</div>`,
            `<span class="grow"></span>${B6('Cancel', 'g')}${B6('Delete task', 'd', 'trash-2')}`,
          ),
        ),
        w(
          580,
          'Инструкции к меткам: задача с такой меткой получает этот текст. Список строками, редактор — в том же окне.',
          M.dlg6(
            540,
            'Label instructions',
            `<div style="padding:12px 14px;display:flex;flex-direction:column;gap:10px"><div class="blk"><div class="mrow">${M.t7lb('security')}<div class="grow tr rl" style="padding-left:8px">Ask Rae to review before a pull request; never log a token.</div><span class="r">All projects${i6('ellipsis', 's')}</span></div><div class="mrow on">${M.t7lb('payments')}<div class="grow tr rl" style="padding-left:8px">Never touch the gateway client without a regression test.</div><span class="r">Atlas${i6('ellipsis', 's')}</span></div></div><div class="blk" style="padding:12px;display:flex;flex-direction:column;gap:10px"><div class="row" style="gap:12px"><div class="grow"><div class="fl">Label</div><div class="inp" style="background:var(--bg4)">payments</div></div><div class="grow"><div class="fl">Applies to</div><div class="inp row" style="background:var(--bg4);justify-content:space-between">Atlas${i6('chevron-down', 'xs fa')}</div></div></div><div><div class="fl">Instructions</div><div class="inp" style="min-height:64px;background:var(--bg4)">Never touch the gateway client without a regression test. Quote the policy line in the report.</div></div></div></div>`,
            `${B6('Add instructions', 'g', 'plus')}<span class="grow"></span>${B6('Done', 'p')}`,
          ),
        ),
        w(
          400,
          'Новый проект: имя, папка и кто выполняет его задачи.',
          M.dlg6(
            360,
            'New project',
            `<div style="padding:14px 18px;display:flex;flex-direction:column;gap:12px"><div><div class="fl">Name</div><div class="inp">Docs site</div></div><div><div class="fl">Default folder</div><div class="inp row" style="justify-content:space-between"><span style="font-family:var(--mono);font-size:12px">~/code/docs</span>${i6('folder-open', 's fa')}</div></div><div><div class="fl">Default agent or team</div><div class="inp row" style="justify-content:space-between"><span class="fa">Choose an agent…</span>${i6('chevron-down', 'xs fa')}</div></div></div>`,
            `<span class="grow"></span>${B6('Cancel', 'g')}${B6('Create project', 'p')}`,
          ),
        ),
      ],
    ],
    [
      'Пусто и загрузка',
      [
        w(
          420,
          'Проектов ещё нет.',
          `<div class="emp6" style="background:var(--bg2);border-radius:12px">${i6('square-kanban', 'l fa')}<b>No projects yet</b><span>A project is a board of tasks with a default folder its agents work in.</span><div class="row" style="margin-top:8px">${B6('New project', 'p', 'plus')}</div></div>`,
        ),
        w(
          776,
          'Загрузка: заготовки того же размера, что карточки, — когда данные придут, ничего не сдвинется.',
          `<div style="display:flex;gap:14px;align-items:flex-start">${[
            ['inbox', 'Backlog', 3],
            ['list', 'To do', 2],
            ['circle-dot', 'In progress', 1],
          ]
            .map(([ic, n, c]) =>
              M.t7col(
                ic,
                n,
                '',
                Array.from(
                  { length: c },
                  () =>
                    `<div class="t7-sk" style="height:96px"><i style="width:44px;margin-top:0"></i><i style="width:88%;margin-top:12px"></i><i style="width:60%"></i><i style="width:36%;margin-top:14px"></i></div>`,
                ).join(''),
              ),
            )
            .join('')}</div>`,
        ),
        w(
          776,
          'Пустая доска нового проекта: колонки на месте, подсказка одна.',
          `<div style="display:flex;gap:14px;align-items:flex-start">${M.t7col('inbox', 'Backlog', 0, `<div style="font-size:12.5px;color:var(--tx2);padding:6px 4px;line-height:1.5">No tasks yet. Write the first one — a title is enough.<div style="margin-top:8px">${B6('New task', 's', 'plus')}</div></div>`)}${M.t7col('list', 'To do', 0, '')}${M.t7col('circle-dot', 'In progress', 0, '')}</div>`,
        ),
      ],
    ],
  ];
  return g
    .map(
      ([h, list]) =>
        `<h3 class="sph">${h}</h3><div class="spx">${list.join('')}</div>`,
    )
    .join('');
};
M.page7 = (
  pal = 'ink',
  th = 'dark',
) => `<!doctype html><html lang="ru"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>Редизайн Geniro — шаг 7</title>
<link href="https://fonts.googleapis.com/css2?family=Inter:wght@400;500;600;700&family=JetBrains+Mono:wght@400;500&display=swap" rel="stylesheet">
<script src="https://cdn.jsdelivr.net/npm/lucide@1.52.0/dist/umd/lucide.min.js"></script>
<style>${M.cssPage1}${M.cssBase}${M.cssALayout}${M.cssPal}${M.css1}${M.cssV}${M.css2}${M.css3}${M.css4}${M.css5}${M.css6}${M.css6b}${M.css6c}${M.css7}</style></head><body><div class="pg">
<div class="eyebrow">Редизайн Geniro · шаг 7 из 13</div>
<h1>Tasks</h1>
<p class="lead">Доска задач в общем каркасе. Перед ней — две вещи из ваших последних сообщений: перерисованные стадии и правило «всё плавно, ничего не прыгает».</p>
<div class="bar"><div class="seg" role="group" aria-label="Тема макета"><button type="button" data-setth="dark" aria-pressed="true">Тёмная</button><button type="button" data-setth="light" aria-pressed="false">Светлая</button></div></div>

<section style="margin-top:8px"><h2>Поправка: стадии команды</h2><p class="lead">Лента из плиток со стрелками снята. Вы не написали, что именно в ней не так, поэтому ниже два разных решения — выбор в первом вопросе внизу. Если не подходит ни одно, напишите там же, что мешает.</p>
${M.fix7(pal, th)}</section>

<section><h2>Плавность: ничего не прыгает</h2><p class="lead">Записал как правило на весь редизайн и на реализацию. Два примера ниже — живые, их можно потрогать.</p>
<div class="rule">
<div><h3>Что это значит на каждом экране</h3><ul><li>Всё, что появляется позже (счётчик, метка состояния, действия под курсором, «Saved», плашка), занимает заранее отведённое место или рисуется поверх — соседи не сдвигаются.</li><li>Панели и окна выезжают или проявляются за 180–220 мс; смена состояния — 120–200 мс; мгновенной смены размера нет.</li><li>Строка, сменившая место в списке, и карточка, сменившая колонку, доезжают туда, а не перескакивают.</li></ul></div>
<div><h3>И что из этого следует</h3><ul><li>Загрузка — заготовки того же размера, что содержимое; при обновлении старое остаётся, пока не готово новое.</li><li>Цифры — моноширинные, в слотах постоянной ширины: идущие часы и стоимость не дёргают строку.</li><li>Прокрутка переживает любое обновление. Зациклено движение только у индикатора работы. При системной настройке «меньше движения» остаётся короткое проявление.</li></ul></div>
</div>
${M.motion7(pal, th)}</section>

<section><h2>Экраны</h2>
<div class="two">
${figc(1280, 800, M.desk7a(pal, th), 'Десктоп 1280 × 800: доска проекта. Колонки без рамок и постоянной ширины, остальные — прокруткой вбок. Данные синтетические.')}
${figc(1280, 800, M.desk7b(pal, th), 'Десктоп: открыта задача на проверке — pull request, отчёт и поле продолжения. Колонки ширину не меняют.')}
</div>
<div class="stage2" style="grid-template-columns:minmax(0,1.62fr) repeat(2,minmax(0,1fr))">
${figc(834, 1112, M.tab7(pal, th), 'Планшет: новая задача поверх доски', 'tabf')}
${figc(390, 844, M.phone7a(pal, th), 'Телефон: одна колонка, статусы — чипами сверху')}
${figc(390, 844, M.phone7b(pal, th), 'Телефон: задача, вкладка Result')}
</div>
<div class="ph3">
${figc(390, 844, M.phone7c(pal, th), 'Телефон: задача, вкладка Task')}
${figc(390, 844, M.phone7d(pal, th), 'Телефон: новая задача на весь экран')}
</div></section>

<section><h2>Что остаётся и что меняется</h2>
<div class="rule">
<div><h3>Остаётся</h3><ul><li>Шесть статусов и шесть колонок; перетаскивание и перемещение с клавиатуры.</li><li>Проект выбирается в шапке; рядом — кто выполняет задачи, autopilot и сколько задач в работе.</li><li>Задача открывается сбоку или во всплывающем окне; отчёт агента и поле продолжения — в ней же.</li><li>Autopilot сам объясняет, почему задача не стартует, и почему он остановился.</li></ul></div>
<div><h3>Меняется</h3><ul><li>Карточка: один ряд меток вместо рамочных чипов, внизу — кто работает и когда; строки «Created…» и описания на карточке нет.</li><li>Колонки без рамок; выбранная карточка — тоном, а не цветной рамкой по скруглению.</li><li>Панель задачи — две вкладки: Task (что сделать) и Result (что получилось).</li><li>Новая задача — как новый чат: заголовок и текст, свойства чипами.</li><li>На телефоне — одна колонка и статусы сверху вместо доски вбок.</li></ul></div>
</div></section>

<section><h2>Все элементы и состояния</h2><p class="lead">Каждый фрагмент — в натуральную величину.</p>
${M.specs7(pal, th)}</section>

<section><h2>Решения этого шага</h2><p class="lead" style="margin-bottom:16px">Когда закончите — нажмите «Шаг 7 принят» в чате или напишите, что поправить.</p>
<div class="qs"><div>
<fieldset class="q"><legend>1. Стадии команды (поправка)</legend>${optc('stages-view', 'rows', 'A · строки одного блока', 'Все этапы, ответственные, цель и переход видны сразу.', true)}${optc('stages-view', 'stepper', 'B · линия шагов', 'Компактнее; цель и переходы — только в редакторе.')}${optc('stages-view', 'other', 'Ни то ни другое', 'Напишите в поле ниже, что мешает.')}</fieldset>
<fieldset class="q"><legend>2. Движение</legend>${optc('motion-level', 'calm', 'Спокойное: короткие переходы, как в примерах', '', true)}${optc('motion-level', 'none', 'Без анимаций вовсе', 'Ничего не прыгает, но и не едет: всё меняется сразу.')}</fieldset>
<fieldset class="q"><legend>3. Карточка задачи</legend>${optc('tk-card', 'compact', 'Компактная: заголовок, ряд меток, кто и когда', '', true)}${optc('tk-card', 'desc', 'Со строкой описания', 'Как сейчас; карточки выше, на экране их меньше.')}</fieldset>
<fieldset class="q"><legend>4. Панель задачи</legend>${optc('tk-panel', 'tabs', 'Две вкладки: Task и Result', 'С отчётом открывается сразу на Result.', true)}${optc('tk-panel', 'scroll', 'Одна прокрутка', 'Как сейчас.')}</fieldset>
</div><div>
<fieldset class="q"><legend>5. Где открывается задача</legend>${optc('tk-panel-place', 'beside', 'Сбоку: доска сужается, колонки ширину не меняют', 'Как сейчас; карточки не перестраиваются.', true)}${optc('tk-panel-place', 'over', 'Поверх доски', 'Доска не двигается совсем, но правые колонки закрыты.')}</fieldset>
<fieldset class="q"><legend>6. Новая задача</legend>${optc('tk-new', 'composer', 'Заголовок и текст, свойства чипами', '', true)}${optc('tk-new', 'form', 'Форма строками', 'Как сейчас.')}</fieldset>
<fieldset class="q"><legend>7. Доска на телефоне</legend>${optc('tk-phone', 'one', 'Одна колонка, статусы чипами сверху', '', true)}${optc('tk-phone', 'scroll', 'Все колонки, прокрутка вбок', 'Как на десктопе.')}</fieldset>
<fieldset class="q"><legend>8. Что поправить на этих экранах</legend><textarea data-geniro-answer="notes" aria-label="Комментарии к шагу 7" placeholder="Чего не хватает, что мешает…"></textarea></fieldset>
</div></div></section>

<section><h2>Как сейчас</h2><p class="lead" style="margin-bottom:16px">Снимки со стенда на свежем main, десктоп.</p>
<div class="shots5"><figure><img src="${SP}/s7/d-board-project.png" alt="Сейчас: доска проекта"><figcaption>Доска проекта: колонки и чипы в рамках</figcaption></figure><figure><img src="${SP}/s7/d-detail.png" alt="Сейчас: панель задачи"><figcaption>Панель задачи: выбранная карточка в цветной рамке</figcaption></figure><figure><img src="${SP}/s7/d-newtask.png" alt="Сейчас: новая задача"><figcaption>Новая задача: форма строками</figcaption></figure><figure><img src="${SP}/s7/d-autopilot.png" alt="Сейчас: autopilot"><figcaption>Autopilot и причины «cannot start»</figcaption></figure><figure><img src="${SP}/s7/d-run.png" alt="Сейчас: запуск задачи"><figcaption>Запуск задачи</figcaption></figure></div></section>

<section><h2>Дальше</h2><p class="lead">Шаг 8 — Projects: галерея и страница проекта.</p></section>
</div><script>${M.script1}</script></body></html>`;
M.fix7html = (h) =>
  M.fixHtml(h)
    .split(`${M.fixHtml(i6('signal-medium', 'xs'))}Priority`)
    .join(`${pri0}Priority`)
    .replace(
      'Three runs in a row failed, so it starts nothing new. Your tasks are untouched.',
      'Autopilot stopped itself: 3 runs failed one after another, so it is no longer starting anything here. Your tasks are untouched.',
    )
    .replace(
      'It hit your usage limit and goes on by itself at <span class="num" style="color:var(--tx)">14:30</span>.',
      'Autopilot hit your usage limit, so it starts nothing here until <span class="num" style="color:var(--tx)">14:30</span>, then goes on by itself. Your tasks are untouched.',
    )
    .replace(
      '<div class="tr" style="color:var(--tx2)">No agent or team on the task or the project</div>',
      '<div class="tr" style="color:var(--tx2)">No agent or team set</div>',
    )
    .replace(
      '<div class="row"><span style="font-weight:600" class="grow">Autopilot</span><i class="sw on"></i></div><div class="blk"',
      '<div class="row"><span style="font-weight:600" class="grow">Autopilot</span><i class="sw on"></i></div><div style="font-size:12px;color:var(--tx2);margin-top:6px;line-height:1.45">Starts tasks from the intake column on its own. Agents run unattended and approve their own commands, shell commands included.</div><div class="blk"',
    )
    .replace(
      /<div class="t7-prow"><span class="l">Folder<\/span><span class="v"><span style="font-family:var\(--mono\);font-size:12px">~\/code\/atlas<\/span><\/span><\/div><\/div><\/div>/,
      '</div><div style="font-size:12px;color:var(--tx3);margin-top:8px">Model and effort are each member’s own.</div></div>',
    )
    .split('Rate limit POST /webhooks per merchant')
    .join('Rate limit webhooks');
M.css8 =
  '\n.p8-path{font-family:var(--mono);font-size:11.5px;color:var(--tx3);white-space:nowrap;overflow:hidden;text-overflow:ellipsis;direction:rtl;text-align:left}\n.p8-sum{display:flex;align-items:center;gap:8px 16px;flex-wrap:wrap;font-size:12.5px;color:var(--tx2);min-width:0}\n.p8-sum b{color:var(--tx);font-weight:500}\n.p8-sum .it{display:inline-flex;align-items:center;gap:6px;white-space:nowrap}\n.p8-col{display:flex;flex-direction:column;gap:20px;max-width:760px;min-width:0}\n.p8-col>*{flex:none}\n.p8-hint{font-size:12px;color:var(--tx3);line-height:1.45;margin-top:6px}\n.p8-tag{display:inline-flex;align-items:center;gap:5px;font-size:11px;font-weight:500;border-radius:4px;padding:0 6px;line-height:18px;background:var(--bg4);color:var(--tx2);white-space:nowrap}\n.p8-tag i{width:6px;height:6px;border-radius:50%;display:block}\n.p8-tag.q{background:transparent;color:var(--tx3);padding:0}\n.p8-ov{position:relative}\n.p8-ov.bar::before{content:"";position:absolute;left:-12px;top:8px;bottom:8px;width:3px;background:var(--att)}\n.p8-fig{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:1px;background:var(--line);border-radius:10px;overflow:hidden}\n.p8-fig>div{background:var(--bg3);padding:10px 14px}\n.p8-fig .l{font-size:12px;color:var(--tx2)}.p8-fig .v{font-size:20px;font-weight:600;margin-top:2px}\n.ap-pg2 .p8-sum{font-size:13.5px}.ap-pg2 .p8-hint{font-size:13px}\n.p8-two{display:grid;grid-template-columns:minmax(0,760px) minmax(0,1fr);gap:28px;align-items:start}.p8-two>div{display:flex;flex-direction:column;gap:20px;min-width:0}.cc-c.hov{box-shadow:none;background:var(--bg4)}.ap-pg2 .lg8{display:none}.pg-hd .crumb{flex:none}.pg-hd .saved{min-width:0;overflow:hidden;text-overflow:ellipsis}';
M.p8who = (w) =>
  w === 'team'
    ? `<span class="row" style="gap:6px"><span class="avs" style="--avs-ring:var(--bg3)">${M.av6('m')}${M.av6('k')}${M.av6('t')}</span>Dev Team</span>`
    : w === 'none'
      ? `<span class="att">Choose who runs</span>`
      : `<span class="row" style="gap:5px">${i6('bot', 'xs')}${w}</span>`;
M.p8card = (o) =>
  `<div class="tcard ${o.hov ? 'hov' : ''}" style="gap:7px"><div class="row" style="gap:8px"><i class="l-gd" style="background:${o.pc}"></i><span class="nm tr">${o.name}</span><span class="t7-id">${o.key}</span><span class="grow"></span>${o.mark || ''}${o.hov ? `<span class="q-ib">${i6('ellipsis', 's')}</span>` : ''}</div><div class="p8-path"><bdi>${o.folder}</bdi></div><div class="ds">${o.desc || '<span class="fa">No description</span>'}</div><div class="ft">${M.p8who(o.who)}<span class="grow"></span><span class="num">${o.counts || ''}</span></div></div>`;
M.P8 = [
  {
    'pc': '#7ba4d8',
    'name': 'Atlas',
    'key': 'ATL',
    'folder': '~/code/atlas',
    'desc':
      'Payments service and its admin console. Node, Postgres, a React admin.',
    'who': 'team',
    'counts': '2 running · 1 waiting',
    'mark':
      '<span class="sc"><i data-lucide="zap" class="ic xs"></i>Autopilot</span>',
  },
  {
    'pc': '#b294d3',
    'name': 'Docs site',
    'key': 'DOC',
    'folder': '~/code/docs',
    'desc': 'Public documentation, built with a static generator.',
    'who': 'claude',
    'counts': '1 running',
  },
  {
    'pc': '#93c89b',
    'name': 'Mobile app',
    'key': 'MOB',
    'folder': '~/code/mobile/app',
    'desc': '',
    'who': 'none',
  },
];
M.p8head = (o = {}) =>
  `<div class="pg-hd"><div><span class="crumb"><span class="p">Projects</span>${i6('chevron-right', 'xs')}<i class="l-gd" style="background:${pcA}"></i><span class="tr">Atlas</span></span><span class="saved">${o.state || i6('check', 'xs') + 'Saved'}</span><span class="grow"></span>${o.narrow ? `<span class="a-ib">${i6('messages-square')}</span>` : B6('Change with chat', 'g', 'messages-square')}${B6('Open board', 's', 'square-kanban')}<span class="a-ib">${i6('ellipsis')}</span></div></div>`;
M.p8sum = (o = {}) =>
  `<div class="p8-sum"><span class="it"><span class="t7-id" style="font-size:12px">ATL</span></span><span class="it">${i6('folder', 'xs')}<span style="font-family:var(--mono);font-size:12px">~/code/atlas</span>${i6('copy', 'xs fa')}</span><span class="it"><span class="avs" style="--avs-ring:var(--bg2)">${M.av6('m')}${M.av6('k')}${M.av6('t')}</span><b>Dev Team</b></span>${o.narrow ? '' : `<span class="it"><b class="num">2</b> running · <b class="num">1</b> waiting</span>`}<span class="it">${i6('zap', 'xs')}Autopilot · <b>To do</b></span></div>`;
M.p8block = (t, first, size, o = {}) =>
  `<div class="mrow">${i6('file-text', 's fa')}<div class="grow" style="min-width:0"><div class="nm tr">${t}</div><div class="rl tr">${first}</div></div><span class="r">${o.aud || ''}<span class="num">${size}</span>${i6('chevron-down', 's')}</span></div>`;
M.p8size = (open) =>
  M.p8size0(open)
    .split('background:var(--bg4)')
    .join('background:color-mix(in srgb,var(--tx3) 45%,transparent)');
M.p8instr = (
  o = {},
) => `<div><div class="fl">Description<span class="h">what this project is</span></div><div class="inp">Payments service and its admin console. Node, Postgres, a React admin.</div></div>
<div><div class="sec-h"><b>Instructions</b><span class="n">2 blocks · ~640 tokens</span><span class="act">${B6('Add block', 'g', 'plus')}</span></div><div class="blk" style="padding:12px;display:flex;flex-direction:column;gap:10px;margin-bottom:8px"><div class="inp" style="font-weight:500;background:var(--bg4)">How we work on payments</div><div class="inp" style="min-height:${o.short ? 60 : 84}px;background:var(--bg4)">Never touch the gateway client without a regression test.<br>Quote the policy line in every report.</div><div class="row"><span class="fa num" style="font-size:12px">~380 tokens · every run in Atlas carries it</span><span class="grow"></span>${B6('Delete block', 'd', 'trash-2')}</div></div><div class="blk">${M.p8block('Branches and pull requests', 'One concern per pull request. Branch from main; never push to main.', '~260')}</div><div class="p8-hint">Sent in this order, after your own custom instructions, to every chat and team started in Atlas. Titles are for you and are not sent. A chat keeps what it started with.</div></div>`;
M.p8auto = (s) =>
  M.p8auto0(s)
    .replace(
      'Stopped itself after 3 failed runs',
      'Stopped after 3 failed runs',
    )
    .replace(
      'Waits for your usage limit · 14:30',
      'Waits for the limit · 14:30',
    );
M.p8cfgRow = (n, d, o = {}) =>
  `<div class="mrow ${o.on ? 'on' : ''}">${i6('grip-vertical', 'xs fa')}<div class="grow" style="min-width:0"><div class="nm tr">${n}</div><div class="rl tr">${d}</div></div><span class="r">${i6('ellipsis', 's')}</span></div>`;
M.p8running = (o = {}) =>
  M.p8running0(o)
    .replace(
      '<span class="n">who a new chat, a card and the autopilot start with</span>',
      '<span class="n lg8">who a new chat, a card and the autopilot start with</span>',
    )
    .replace(
      '<span class="n">saved new-chat setups</span>',
      '<span class="n lg8">saved new-chat setups</span>',
    );
M.p8mrow = (k, name, role, cli, ch, on) =>
  `<div class="mrow ${on ? 'on' : ''}">${M.av6(k, 'lg')}<div class="grow" style="min-width:0"><div class="row" style="gap:7px"><span class="nm tr">${name}</span>${ch ? `<span class="p8-tag"><i style="background:${pcA}"></i>${ch} changed for Atlas</span>` : ''}</div><div class="rl tr">${role}</div></div><span class="r"><span class="tr">${cli}</span>${i6('chevron-right', 's')}</span></div>`;
M.p8team = (
  sel,
) => `<div class="row" style="font-size:12.5px;color:var(--tx2);gap:10px"><span class="grow">How <b style="color:var(--tx);font-weight:500">Dev Team</b> works in Atlas. Changes here apply to Atlas’s runs only; the team itself stays as it is.</span>${B6('Manage team', 'g', 'arrow-up-right')}</div>
<div><div class="sec-h"><b>Members</b><span class="n">4</span></div><div class="blk">${M.p8mrow('m', 'Mira', 'Manager — runs the work and answers the user', 'claude · fable')}${M.p8mrow('k', 'Kenji', 'Senior Engineer — makes the change', 'claude · opus', 2, sel === 'k')}${M.p8mrow('t', 'Tess', 'QA — writes and runs the tests', 'cursor · gpt-5')}${M.p8mrow('r', 'Rae', 'Reviewer — reads every diff before a pull request', 'codex · default', 1)}</div></div>
<div><div class="sec-h"><b>Team blocks only in Atlas</b><span class="n">1</span><span class="act">${B6('Add block', 'g', 'plus')}</span></div><div class="blk">${M.p8block('Atlas release train', 'Ship on Tuesdays; tag the release before the pull request merges.', '~210', { aud: `<span class="avs" style="--avs-ring:var(--bg3)">${M.av6('m')}${M.av6('r')}</span>` })}</div><div class="p8-hint">For the members you pick, carried only by Atlas’s runs of this team. For every member, use Atlas’s instructions.</div></div>`;
M.p8page = (tab, body, o = {}) =>
  `<div class="pg-main" style="border-radius:${o.r || 10}px 0 0 0">${M.p8head(o)}<div class="pg-bd"><div>${M.p8sum(o)}${M.tabsP(tab, P8TABS)}${o.two ? `<div class="p8-two"><div>${body}</div><div>${o.two}</div></div>` : `<div class="p8-col" ${o.wide ? 'style="max-width:none"' : ''}>${body}</div>`}</div></div></div>`;
M.desk8 = (pal, th, label, inner) =>
  `<div class="mk desk" data-dir="a" data-pal="${pal}" data-th="${th}" role="img" aria-label="${label}">${M.titleBar}<div class="a-body">${M.rail6('folder-git-2')}${inner}</div></div>`;
M.desk8a = (pal, th) =>
  M.desk8(
    pal,
    th,
    'Projects, десктоп: галерея проектов',
    `<div class="pg-main"><div class="pg-hd"><div><span class="crumb">Projects</span><span class="fa num" style="font-size:12.5px">3</span><span class="grow"></span>${B6('New project', 'p', 'plus')}</div></div><div class="pg-bd"><div><div class="tcards">${M.P8.map((p, i) => M.p8card({ ...p, hov: i === 1 })).join('')}</div><div><div class="sec-h"><b>Run configurations without a project</b><span class="n">2 · they stay in the + menu under No project until moved</span></div><div class="blk">${[
      ['Scratch on Desktop', 'claude · sonnet · ~/Desktop/scratch'],
      ['Old monorepo', 'codex · default · ~/code/legacy'],
    ]
      .map(
        ([n, d]) =>
          `<div class="mrow"><div class="grow" style="min-width:0"><div class="nm tr">${n}</div><div class="rl tr">${d}</div></div><span class="r"><span class="pick" style="padding:0 9px;background:var(--bg4);color:var(--tx)">Move to${i6('chevron-down', 'xs fa')}</span>${i6('trash-2', 's')}</span></div>`,
      )
      .join('')}</div></div></div></div></div>`,
  );
M.desk8b = (pal, th) =>
  M.desk8(
    pal,
    th,
    'Projects, десктоп: страница проекта, вкладка Instructions',
    M.p8page('Instructions', M.p8instr(), {
      two:
        M.p8sizeC(true) +
        `<div class="p8-hint" style="margin-top:-12px">What every turn here carries before its prompt. A team adds its own on top.</div>`,
    }),
  );
M.p8sheet = (o = {}) =>
  `<div class="sht" ${o.st ? `style="${o.st}"` : ''}>${M.sheetHead('k', 'Kenji', `in <span style="color:var(--tx)">Atlas</span> · claude · opus`, o)}${M.shtTabs('Model')}<div class="sht-b"><div><div class="blk" style="padding:2px 12px">${[
    ['Agent', 'claude', 0],
    ['Profile', 'Work profile', 1],
    ['Model', 'opus', 1],
    ['Effort', 'high', 0],
    ['Approval', 'ask', 0],
    ['Auto-compact', 'at 80%', 0],
  ]
    .map(
      ([a, b, ov]) =>
        `<div class="srow"><span>${a}</span>${ov ? `<span class="p8-tag" style="margin-left:6px"><i style="background:${pcA}"></i>Atlas</span>` : `<span class="p8-tag q" style="margin-left:6px">Team</span>`}<span class="v">${b}${i6('chevrons-up-down', 'xs fa')}${ov ? i6('rotate-ccw', 'xs') : ''}</span></div>`,
    )
    .join(
      '',
    )}</div><div class="p8-hint">Changing a row overrides it for Atlas; the arrow brings the team’s value back.</div></div><div><div class="sec-h"><b>Pool</b><span class="p8-tag q">Team</span></div><div class="blk"><div class="mrow"><span class="num fa" style="width:14px">1</span><span class="grow tr">claude · sonnet</span><span class="r">this member</span></div><div class="mrow"><span class="num fa" style="width:14px">2</span><span class="grow tr">codex · default</span></div></div></div><div style="margin-top:auto">${B6('Restore team settings', 'g', 'rotate-ccw')}</div></div></div>`;
M.desk8c = (pal, th) =>
  M.desk8(
    pal,
    th,
    'Projects, десктоп: вкладка Team и участник в проекте',
    M.p8page('Team', M.p8team('k'), { narrow: true }) + M.p8sheet(),
  );
M.tab8 = (pal, th) =>
  `<div class="mk tab" data-dir="a" data-pal="${pal}" data-th="${th}" role="img" aria-label="Projects, планшет: вкладка Running"><div class="tab-sb"><span>9:41</span><span class="row" style="gap:5px">${i6('wifi', 's')}${i6('battery-full')}</span></div><div class="a-body">${M.rail6('folder-git-2')}${M.p8page('Running', M.p8running({ more: true }), { narrow: true, r: 12, wide: true })}</div></div>`;
M.tabs8p =
  '<div class="ap-tabs"><div class="ap-tab "><i data-lucide="message-square" class="ic "></i><span>Chats</span><span class="a-badge">3</span></div><div class="ap-tab "><i data-lucide="radio-tower" class="ic "></i><span>Command</span></div><div class="ap-tab "><i data-lucide="square-kanban" class="ic "></i><span>Tasks</span></div><div class="ap-tab "><i data-lucide="users-round" class="ic "></i><span>Teams</span></div><div class="ap-tab on"><i data-lucide="ellipsis" class="ic "></i><span>More</span></div></div><div style="background:var(--bg1)"><div class="home"><i></i></div></div>';
M.phone8a = (pal, th) =>
  M.phone6(
    pal,
    th,
    'Projects, телефон: галерея',
    `<div class="ap-h"><span class="ap-ib" style="margin-left:-10px">${i6('chevron-left', 'l')}</span><span class="ttl grow">Projects</span><span class="ap-ib" style="background:var(--ac);color:var(--ac-ink)">${i6('plus', 'l')}</span></div><div class="ap-pg2">${M.P8.map(M.p8card).join('')}</div>${M.tabs8p}`,
  );
M.phone8b = (pal, th) =>
  M.phone6(
    pal,
    th,
    'Projects, телефон: проект, вкладка Instructions',
    `${M.pBack('Atlas', 'ATL · Saved', `<span class="ap-ib">${i6('messages-square', 'l')}</span><span class="ap-ib">${i6('ellipsis', 'l')}</span>`)}${phead8}${ptabs8('Instructions')}<div class="ap-pg2" style="padding-top:14px;gap:16px">${M.p8instr({ short: true })}</div>${M.tabs8p}`,
  );
M.phone8c = (pal, th) =>
  M.phone6(
    pal,
    th,
    'Projects, телефон: проект, вкладка Running',
    `${M.pBack('Atlas', 'ATL · Saved', `<span class="ap-ib">${i6('messages-square', 'l')}</span><span class="ap-ib">${i6('ellipsis', 'l')}</span>`)}${phead8}${ptabs8('Running')}<div class="ap-pg2" style="padding-top:14px;gap:16px">${M.p8running({ noRest: true })}</div>${M.tabs8p}`,
  );
M.phone8d = (pal, th) =>
  M.phone6(
    pal,
    th,
    'Projects, телефон: участник команды в проекте',
    `${M.pBack('Atlas · Team', '', '')}<div class="sht-h" style="padding:14px 14px 10px">${M.av6('k', 'xl')}<div class="grow" style="min-width:0"><div class="tr" style="font-size:18px;font-weight:600">Kenji</div><div class="tr" style="font-size:13.5px;color:var(--tx2);margin-top:1px">in Atlas · claude · opus</div></div></div><div class="row" style="gap:2px;padding:0 12px 10px;border-bottom:1px solid var(--line);flex:none">${['Role', 'Model', 'Tools', 'Results'].map((t) => `<span class="ins-tab ${t === 'Role' ? 'on' : ''}" style="height:32px;font-size:14px;padding:0 12px">${t}</span>`).join('')}</div><div class="ap-pg2" style="padding-top:14px;gap:14px"><div><div class="fl">Role<span class="p8-tag q">Team</span></div><div style="font-size:15px;line-height:1.45">Senior Engineer — makes the change</div></div><div><div class="fl">Instructions<span class="p8-tag q">Team</span></div><div style="font-size:15px;line-height:1.45;color:var(--tx2)">Make the smallest change that passes the full check. Say what you did not verify…</div><div style="margin-top:6px">${B6('Open full text', 'g', 'maximize-2')}</div></div><div><div class="fl">Extra instructions for Atlas<span class="p8-tag"><i style="background:${pcA}"></i>Atlas</span></div><div class="inp" style="min-height:120px">In Atlas, never edit the gateway client without Tess’s regression test in the same branch.</div><div class="p8-hint">Added after its own instructions in Atlas’s runs only. The team’s text is edited on the team’s page.</div></div></div><div style="background:var(--bg2)">${M.homeBar}</div>`,
  );
M.fix8 = (pal, th) => {
  const w = wrap7(pal, th);
  return `<div class="spx">${w(532, 'Вариант A · метка в строке заголовка: «⚡ Autopilot» после счётчика. Нажатие открывает настройки autopilot. Карточки во всех колонках начинаются на одной высоте.', `<div style="display:flex;gap:14px;align-items:flex-start">${colHead(`<span class="sc" style="margin-left:2px">${i6('zap', 'xs')}Autopilot</span>`)}${colPlain}</div>`)}${w(532, 'Вариант B · только значок ⚡ у названия; слова — в подсказке при наведении.', `<div style="display:flex;gap:14px;align-items:flex-start">${colHead(`<span class="fa" style="display:inline-flex">${i6('zap', 's')}</span>`)}${colPlain}</div>`)}${w(532, 'Вариант C · в колонке ничего: откуда берёт задачи autopilot, сказано только чипом в шапке доски («Autopilot · To do»).', `<div style="display:flex;gap:14px;align-items:flex-start">${colHead('')}${colPlain}</div>`)}${w(300, 'Те же состояния метки: autopilot остановлен и ждёт лимита.', `<div style="display:flex;flex-direction:column;gap:12px"><div class="t7-ch">${i6('list', 's fa')}<span>To do</span><span class="n num">2</span><span class="sc att" style="margin-left:2px">${i6('zap', 'xs')}Stopped</span><span class="add">${i6('plus', 's')}</span></div><div class="t7-ch">${i6('list', 's fa')}<span>To do</span><span class="n num">2</span><span class="sc" style="margin-left:2px">${i6('zap', 'xs')}Waits · <span class="num">14:30</span></span><span class="add">${i6('plus', 's')}</span></div></div>`)}</div>`;
};
M.specs8 = (pal, th) => {
  const w = wrap7(pal, th);
  const cmp = w(
    420,
    'Две пометки рядом (вопрос 4): сверху — имя проекта с точкой, снизу — прямая короткая полоска у края блока.',
    `<div style="display:flex;flex-direction:column;gap:12px"><div class="blk" style="padding:2px 12px"><div class="srow"><span>Profile</span><span class="p8-tag" style="margin-left:6px"><i style="background:${pcA}"></i>Atlas</span><span class="v">Work profile${i6('chevrons-up-down', 'xs fa')}${i6('rotate-ccw', 'xs')}</span></div><div class="srow"><span>Effort</span><span class="p8-tag q" style="margin-left:6px">Team</span><span class="v">high${i6('chevrons-up-down', 'xs fa')}</span></div></div><div class="blk" style="padding:2px 12px"><div class="srow p8-ov bar"><span>Profile</span><span class="p8-tag q" style="margin-left:6px;color:var(--tx2)">Atlas</span><span class="v">Work profile${i6('chevrons-up-down', 'xs fa')}${i6('rotate-ccw', 'xs')}</span></div><div class="srow"><span>Effort</span><span class="p8-tag q" style="margin-left:6px">Team</span><span class="v">high${i6('chevrons-up-down', 'xs fa')}</span></div></div></div>`,
  );
  let s = M.specs8a(pal, th).replace(
    'Changed elsewhere · not saved',
    'Changed elsewhere',
  );
  const needle =
    'flex-basis:420px"><div class="fit" data-w="420" style="max-width:420px"><div style="width:420px"><div class="mk sp-b sp-col" data-dir="a" data-pal="' +
    pal +
    '" data-th="' +
    th +
    '"><div style="display:flex;flex-direction:column;gap:12px"><div><div class="blk" style="padding:4px 12px"><div class="t7-prow"><span class="l" style="width:120px">Autopilot';
  s = s.replace(needle, needle.split('420').join('480'));
  const li = s.lastIndexOf('</figure></div>');
  return (
    s.slice(0, li) +
    '</figure>' +
    cmp +
    '</div>' +
    s.slice(li + '</figure></div>'.length)
  );
};
M.page8 = (
  pal = 'ink',
  th = 'dark',
) => `<!doctype html><html lang="ru"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>Редизайн Geniro — шаг 8</title>
<link href="https://fonts.googleapis.com/css2?family=Inter:wght@400;500;600;700&family=JetBrains+Mono:wght@400;500&display=swap" rel="stylesheet">
<script src="https://cdn.jsdelivr.net/npm/lucide@1.52.0/dist/umd/lucide.min.js"></script>
<style>${M.cssPage1}${M.cssBase}${M.cssALayout}${M.cssPal}${M.css1}${M.cssV}${M.css2}${M.css3}${M.css4}${M.css5}${M.css6}${M.css6b}${M.css6c}${M.css7}${M.css8}</style></head><body><div class="pg">
<div class="eyebrow">Редизайн Geniro · шаг 8 из 13</div>
<h1>Projects</h1>
<p class="lead">Галерея проектов и страница проекта в общем каркасе. Сначала — поправка по вашему снимку: подпись под заголовком приёмной колонки.</p>
<div class="bar"><div class="seg" role="group" aria-label="Тема макета"><button type="button" data-setth="dark" aria-pressed="true">Тёмная</button><button type="button" data-setth="light" aria-pressed="false">Светлая</button></div></div>

<section style="margin-top:8px"><h2>Поправка: «Autopilot starts tasks here»</h2><p class="lead">Отдельную строку под заголовком колонки я убрал: она ещё и сдвигала карточки этой колонки ниже соседних. Ниже три способа пометить колонку, откуда autopilot берёт задачи, — выбор в первом вопросе внизу.</p>
${M.fix8(pal, th)}</section>

<section><h2>Экраны</h2>
<div class="two">
${figc(1280, 800, M.desk8a(pal, th), 'Десктоп 1280 × 800: галерея. В карточке — папка, кто выполняет, задачи в работе и autopilot; нулей и «No instructions yet» нет. Данные синтетические.')}
${figc(1280, 800, M.desk8b(pal, th), 'Десктоп: страница проекта, вкладка Instructions. Одна колонка вместо двух колонок рамочных карточек.')}
${figc(1280, 800, M.desk8c(pal, th), 'Десктоп: вкладка Team и участник, как он работает в этом проекте. Изменённое для проекта помечено его именем.')}
</div>
<div class="stage2" style="grid-template-columns:minmax(0,1.62fr) repeat(2,minmax(0,1fr))">
${figc(834, 1112, M.tab8(pal, th), 'Планшет: вкладка Running', 'tabf')}
${figc(390, 844, M.phone8a(pal, th), 'Телефон: галерея (раздел More)')}
${figc(390, 844, M.phone8b(pal, th), 'Телефон: проект, Instructions')}
</div>
<div class="ph3">
${figc(390, 844, M.phone8c(pal, th), 'Телефон: проект, Running')}
${figc(390, 844, M.phone8d(pal, th), 'Телефон: участник команды в проекте')}
</div></section>

<section><h2>Что остаётся и что меняется</h2>
<div class="rule">
<div><h3>Остаётся, как вы решали раньше</h3><ul><li>Проект — одна папка, одна доска, один набор инструкций; ключ карточек, «Change with chat», «Open board».</li><li>Переопределения команды живут на странице проекта: настройки участника, добавка к его инструкциям, блоки только для проекта, «Restore team settings», «Manage team».</li><li>Текст команды здесь только читается; стадии — командные, без добавок проекта.</li><li>Автосохранение; при изменении в другом месте набранное остаётся и предлагается «Reload».</li></ul></div>
<div><h3>Меняется</h3><ul><li>Вместо «героя» и двух колонок рамочных карточек — шапка, строка сводки и три вкладки: Instructions, Running, Team.</li><li>Пояснения под каждым заголовком сжаты до одной строки там, где они нужны.</li><li>Блоки инструкций и конфигурации — строки, раскрывается одна.</li><li>Участники команды — те же строки и тот же лист с вкладками, что на странице команды.</li><li>Изменённая для проекта настройка помечена именем проекта и стрелкой возврата, без цветной кромки.</li></ul></div>
</div></section>

<section><h2>Все элементы и состояния</h2><p class="lead">Каждый фрагмент — в натуральную величину.</p>
${M.specs8(pal, th)}</section>

<section><h2>Решения этого шага</h2><p class="lead" style="margin-bottom:16px">Когда закончите — нажмите «Шаг 8 принят» в чате или напишите, что поправить.</p>
<div class="qs"><div>
<fieldset class="q"><legend>1. Метка приёмной колонки (поправка)</legend>${optc('intake-mark', 'tag', 'A · «⚡ Autopilot» в строке заголовка', 'Видно без наведения; состояния «Stopped» и «Waits» там же.', true)}${optc('intake-mark', 'glyph', 'B · только значок ⚡', 'Слова — в подсказке.')}${optc('intake-mark', 'none', 'C · в колонке ничего', 'Только чип в шапке доски.')}</fieldset>
<fieldset class="q"><legend>2. Галерея проектов</legend>${optc('pj-gallery', 'cards', 'Карточки, как у команд', '', true)}${optc('pj-gallery', 'rows', 'Строки', 'Плотнее, без описания.')}</fieldset>
<fieldset class="q"><legend>3. Страница проекта</legend>${optc('pj-page', 'tabs', 'Три вкладки: Instructions · Running · Team', 'Как страница команды.', true)}${optc('pj-page', 'column', 'Одна длинная колонка разделов', 'Без вкладок, всё прокруткой.')}${optc('pj-page', 'cards', 'Две колонки карточек', 'Как сейчас.')}</fieldset>
</div><div>
<fieldset class="q"><legend>4. Пометка «изменено для проекта»</legend>${optc('pj-override-mark', 'tag', 'Имя проекта с точкой и стрелка возврата', '', true)}${optc('pj-override-mark', 'bar', 'Прямая короткая полоска слева от строки, имя и стрелка', 'Ближе к нынешней цветной кромке.')}</fieldset>
<fieldset class="q"><legend>5. Сводка под шапкой</legend>${optc('pj-summary', 'strip', 'Одна строка фактов', 'Ключ, папка, исполнитель, задачи, autopilot.', true)}${optc('pj-summary', 'hero', 'Крупный блок с плиткой-ключом', 'Как сейчас.')}</fieldset>
<fieldset class="q"><legend>6. Что поправить на этих экранах</legend><textarea data-geniro-answer="notes" aria-label="Комментарии к шагу 8" placeholder="Чего не хватает, что мешает…"></textarea></fieldset>
</div></div></section>

<section><h2>Как сейчас</h2><p class="lead" style="margin-bottom:16px">Снимки со стенда на свежем main, десктоп.</p>
<div class="shots5"><figure><img src="${SP}/s8/d-library.png" alt="Сейчас: галерея проектов"><figcaption>Галерея</figcaption></figure><figure><img src="${SP}/s8/d-project-1.png" alt="Сейчас: страница проекта, верх"><figcaption>Страница проекта: герой и две колонки карточек</figcaption></figure><figure><img src="${SP}/s8/d-project-2.png" alt="Сейчас: страница проекта, середина"><figcaption>Правая колонка длиннее левой</figcaption></figure><figure><img src="${SP}/s8/d-project-3.png" alt="Сейчас: команда в проекте"><figcaption>Команда в проекте: крупные карточки участников</figcaption></figure><figure><img src="${SP}/s8/d-member.png" alt="Сейчас: участник в проекте"><figcaption>Участник в проекте и редактор конфигурации</figcaption></figure></div></section>

<section><h2>Дальше</h2><p class="lead">Шаг 9 — Knowledge: список документов и документ.</p></section>
</div><script>${M.script1}</script></body></html>`;
M.p8sizeC = (open) =>
  M.p8size(open)
    .replace(
      '<span class="n">what every turn here carries before its prompt</span>',
      '<span class="n">every turn</span>',
    )
    .replace('<span>A team adds its own on top.</span>', '');
M.p8running0 = (
  o = {},
) => `<div><div class="sec-h"><b>Runs as</b><span class="n">who a new chat, a card and the autopilot start with</span></div><div class="blk" style="padding:4px 12px"><div class="t7-prow"><span class="l" style="width:120px">Agent or team</span><span class="v"><span class="avs" style="--avs-ring:var(--bg3)">${M.av6('m')}${M.av6('k')}${M.av6('t')}</span>Dev Team${i6('chevron-down', 'xs fa')}</span></div></div></div>
<div><div class="sec-h"><b>Task board</b><span class="act">${B6('Open board', 'g', 'arrow-up-right')}</span></div><div class="p8-fig" style="margin-bottom:8px"><div><div class="l">Running</div><div class="v num">2</div></div><div><div class="l">Waiting in To do</div><div class="v num">1</div></div></div>${M.p8auto('on')}</div>
<div><div class="sec-h"><b>Run configurations</b><span class="n">saved new-chat setups</span><span class="act">${B6('New configuration', 'g', 'plus')}</span></div><div class="blk">${M.p8cfgRow('Quick fix', 'claude · sonnet · ~/code/atlas · asks before commands')}${M.p8cfgRow('Full team on a branch', 'Dev Team · ~/code/atlas · new worktree')}${o.more ? M.p8cfgRow('Review only', 'codex · default · ~/code/atlas') : ''}</div></div>
${
  o.noRest
    ? ''
    : `<div><div class="sec-h"><b>Lessons from threads</b></div><div class="blk" style="padding:4px 12px"><div class="t7-prow"><span class="l grow" style="width:auto">Offer a reflection on what went wrong</span><span class="seg3"><span class="on">Inherit</span><span>On</span><span>Off</span></span></div></div><div class="p8-hint">Inherit — on, from the app setting.</div></div>
<div class="blk"><div class="mrow">${i6('book-open', 's fa')}<div class="grow" style="min-width:0"><div class="nm">Knowledge</div><div class="rl tr">Documents agents read when a task calls for them</div></div><span class="r">${i6('arrow-up-right', 's')}</span></div></div>`
}`;
M.p8size0 = (open) =>
  `<div><div class="sec-h"><b>Instruction size</b><span class="n">what every turn here carries before its prompt</span></div><div class="blk">${[
    ['Claude', '~2.9k', [58, 6, 2, 22, 12]],
    ['Cursor', '~3.0k', [60, 6, 2, 21, 11]],
    ['Codex', '~2.9k', [58, 6, 2, 22, 12]],
  ]
    .map(
      ([n, s, p], i) =>
        `<div class="mrow" style="padding:8px 12px">${i6('bot', 's fa')}<span style="width:56px;flex:none">${n}</span><div class="sbar">${p.map((w, j) => `<i style="width:${w}%;background:${['var(--bg4)', 'var(--tx3)', 'var(--tx3)', 'var(--tx)', 'var(--tx2)'][j]}"></i>`).join('')}</div><span class="num fa" style="width:44px;text-align:right">${s}</span>${i6(open && i === 0 ? 'chevron-up' : 'chevron-down', 's fa')}</div>${
          open && i === 0
            ? `<div style="padding:2px 12px 10px 42px;font-size:12px;color:var(--tx2)">${[
                ['Geniro preamble', '~1.7k'],
                ['Your custom instructions', '~180'],
                ['Reply language', '~40'],
                ['Atlas instructions', '~640'],
                ['Memory index', '~340'],
              ]
                .map(
                  ([a, b]) =>
                    `<div class="row" style="justify-content:space-between;height:22px"><span>${a}</span><span class="num">${b}</span></div>`,
                )
                .join('')}</div>`
            : ''
        }`,
    )
    .join(
      '',
    )}</div><div class="lg" style="margin-top:8px"><span><i style="background:var(--bg4)"></i>Geniro</span><span><i style="background:var(--tx3)"></i>Yours</span><span><i style="background:var(--tx)"></i>This project</span><span><i style="background:var(--tx2)"></i>Memory</span><span>A team adds its own on top.</span></div></div>`;
M.p8auto0 = (state = 'on') =>
  `<div class="blk" style="padding:4px 12px"><div class="t7-prow"><span class="l" style="width:120px">Autopilot</span><span class="v grow" style="justify-content:space-between;flex-wrap:nowrap"><span class="${state === 'stopped' ? 'att' : ''}">${{ on: 'Starts tasks on its own', off: 'Tasks are started by hand', stopped: 'Stopped itself after 3 failed runs', wait: 'Waits for your usage limit · 14:30' }[state]}</span>${state === 'stopped' ? B6('Start it again', 's') : state === 'wait' ? B6('Start it now', 's') : `<i class="sw ${state === 'on' ? 'on' : ''}"></i>`}</span></div>${state === 'off' ? '' : `<div class="t7-prow"><span class="l" style="width:120px">Intake column</span><span class="v">To do${i6('chevron-down', 'xs fa')}</span></div><div class="t7-prow"><span class="l" style="width:120px">Runs at once</span><span class="v"><span class="pick" style="padding:0 4px;gap:8px;background:var(--bg4)">${i6('minus', 'xs fa')}<span class="num">2</span>${i6('plus', 'xs fa')}</span></span></div>`}</div>${state === 'on' ? `<div class="p8-hint">Agents run unattended and approve their own commands, shell commands included.</div>` : ''}`;
M.specs8a = (pal, th) => {
  const w = wrap7(pal, th);
  const hd = (st) =>
    `<div class="pg-hd" style="background:var(--bg2);border-bottom:0;border-radius:8px"><div style="padding:0 16px"><span class="crumb"><span class="p">Projects</span>${i6('chevron-right', 'xs')}<i class="l-gd" style="background:${pcA}"></i><span class="tr">Atlas</span></span>${st}<span class="grow"></span>${B6('Change with chat', 'g', 'messages-square')}${B6('Open board', 's', 'square-kanban')}<span class="a-ib">${i6('ellipsis')}</span></div></div>`;
  const shSt = 'width:420px;border-left:0;border-radius:12px;overflow:hidden';
  const g = [
    [
      'Галерея',
      [
        w(
          820,
          'Карточка проекта: с командой, autopilot и задачами в работе; с одним агентом; исполнитель не выбран; autopilot остановлен; длинное имя и путь — путь режется слева, конец папки виден.',
          `<div class="tcards" style="grid-template-columns:repeat(2,minmax(0,1fr))">${M.p8card(M.P8[0])}${M.p8card(M.P8[1])}${M.p8card(M.P8[2])}${M.p8card({ ...M.P8[0], name: 'Billing', key: 'BIL', folder: '~/code/billing', desc: 'Invoices, taxes and the nightly reconciliation job.', counts: '3 waiting', mark: `<span class="sc att">${i6('zap', 'xs')}Autopilot stopped</span>` })}${M.p8card({ pc: '#e3a56f', name: 'A deliberately long project name that has to be cut before its key', key: 'LONG', folder: '~/code/clients/very-long-client-name/monorepo/packages/frontend-admin-console', desc: 'A description that also runs long enough to be cut on its second line, so every card in the row keeps one height whatever is written in it.', who: 'codex', counts: '12 running · 40 waiting', hov: true })}</div>`,
        ),
        w(
          420,
          'Проектов ещё нет.',
          `<div class="emp6" style="background:var(--bg2);border-radius:12px">${i6('folder-git-2', 'l fa')}<b>No projects yet</b><span>One folder, one board, one set of standing instructions.</span><div class="row" style="margin-top:8px">${B6('New project', 'p', 'plus')}</div></div>`,
        ),
        w(
          400,
          'Удаление проекта: сказано, что уходит и что остаётся.',
          M.dlg6(
            360,
            'Delete Atlas?',
            `<div style="padding:14px 18px;font-size:13px;line-height:1.5;color:var(--tx2)">Its board with <span style="color:var(--tx)">9 tasks</span>, its instructions, run configurations and its overrides of Dev Team go. The folder <span style="font-family:var(--mono);font-size:12px;color:var(--tx)">~/code/atlas</span> and the chats stay.</div>`,
            `<span class="grow"></span>${B6('Cancel', 'g')}${B6('Delete project', 'd', 'trash-2')}`,
          ),
        ),
      ],
    ],
    [
      'Шапка страницы проекта',
      [
        w(
          776,
          'Состояния сохранения: сохранено; сохраняется; чат проекта меняет его; текст изменён в другом месте — набранное сохранено, предлагается перечитать.',
          `<div style="display:flex;flex-direction:column;gap:8px">${hd(`<span class="saved">${i6('check', 'xs')}Saved</span>`)}${hd(`<span class="saved"><span class="spin" style="width:10px;height:10px"></span>Saving…</span>`)}${hd(`<span class="saved" style="color:var(--tx2)"><span class="spin" style="width:10px;height:10px"></span>The project chat is changing it</span>`)}${hd(`<span class="saved" style="color:var(--att)">${i6('triangle-alert', 'xs')}Changed elsewhere · not saved</span>${B6('Reload', 's')}`)}</div>`,
        ),
        w(
          240,
          'Меню проекта.',
          `<div class="mn"><div class="mn-i">${i6('pencil', 's')}<span>Rename</span></div><div class="mn-i">${i6('copy', 's')}<span>Copy folder path</span></div><div class="mn-sep"></div><div class="mn-i" style="color:var(--bad)">${i6('trash-2', 's bad')}<span>Delete project</span></div></div>`,
        ),
        w(
          520,
          'Сводка под шапкой: ключ карточек, папка, кто выполняет, задачи в работе, autopilot. Цифра появляется, когда прочитана, — место под неё отведено.',
          `<div style="display:flex;flex-direction:column;gap:12px">${M.p8sum()}<div class="p8-sum"><span class="it"><span class="t7-id" style="font-size:12px">MOB</span></span><span class="it">${i6('folder', 'xs')}<span style="font-family:var(--mono);font-size:12px">~/code/mobile/app</span>${i6('copy', 'xs fa')}</span><span class="it att">${i6('bot', 'xs')}Choose who runs</span><span class="it">${i6('zap', 'xs')}Autopilot off</span></div></div>`,
        ),
      ],
    ],
    [
      'Вкладка Instructions',
      [
        w(
          600,
          'Описание и блоки инструкций: один раскрыт, остальные строками. Пояснение — одной строкой под списком.',
          M.p8instr(),
          'sp-col',
        ),
        w(
          600,
          'Размер инструкций по CLI: одна полоса на агента, по нажатию — из чего она складывается.',
          M.p8size(true),
          'sp-col',
        ),
        w(
          420,
          'Инструкций ещё нет.',
          `<div><div class="sec-h"><b>Instructions</b></div><div class="emp6" style="padding:22px 16px;background:var(--bg3);border-radius:10px"><b>No instructions yet</b><span>What every agent run in this project is told.</span><div class="row" style="margin-top:6px">${B6('Add block', 's', 'plus')}</div></div></div>`,
          'sp-col',
        ),
      ],
    ],
    [
      'Вкладка Running',
      [
        w(
          600,
          'Кто выполняет, доска с autopilot, конфигурации запуска, уроки и знания — одной колонкой.',
          M.p8running(),
          'sp-col',
        ),
        w(
          420,
          'Исполнитель — один агент: его настройки тут же; не выбран — строка просит выбрать.',
          `<div style="display:flex;flex-direction:column;gap:12px"><div class="blk" style="padding:4px 12px"><div class="t7-prow"><span class="l" style="width:120px">Agent or team</span><span class="v">${i6('bot', 'xs')}claude${i6('chevron-down', 'xs fa')}</span></div>${[
            ['Model', 'sonnet'],
            ['Effort', 'high'],
            ['Approval', 'ask'],
          ]
            .map(
              ([a, b]) =>
                `<div class="t7-prow"><span class="l" style="width:120px">${a}</span><span class="v">${b}${i6('chevron-down', 'xs fa')}</span></div>`,
            )
            .join(
              '',
            )}</div><div class="blk" style="padding:4px 12px"><div class="t7-prow"><span class="l" style="width:120px">Agent or team</span><span class="v att">Choose an agent or team${i6('chevron-down', 'xs')}</span></div></div></div>`,
          'sp-col',
        ),
        w(
          420,
          'Autopilot выключен, остановился сам и ждёт лимита.',
          `<div style="display:flex;flex-direction:column;gap:12px"><div>${M.p8auto('off')}</div><div>${M.p8auto('stopped')}</div><div>${M.p8auto('wait')}</div></div>`,
          'sp-col',
        ),
        w(
          600,
          'Конфигурация запуска раскрыта: те же строки, что у нового чата. Пустая строка значит «решит CLI».',
          `<div><div class="sec-h"><b>Run configurations</b><span class="act">${B6('New configuration', 'g', 'plus')}</span></div><div class="blk" style="padding:12px;display:flex;flex-direction:column;gap:10px;margin-bottom:8px"><div class="inp" style="font-weight:500;background:var(--bg4)">Quick fix</div><div class="blk" style="padding:2px 12px;background:var(--bg4)">${[
            ['Opens with', 'Agent · claude'],
            ['Folder', '~/code/atlas'],
            ['Profile', 'Default profile'],
            ['Approvals', 'ask'],
            ['Model', 'sonnet'],
            ['Effort', 'CLI default'],
            ['Code mode', 'Off'],
          ]
            .map(
              ([a, b]) =>
                `<div class="srow"><span>${a}</span><span class="v">${b}${i6('chevrons-up-down', 'xs fa')}</span></div>`,
            )
            .join(
              '',
            )}</div><div class="row"><span class="fa" style="font-size:12px">Chats it starts receive Atlas’s instructions.</span><span class="grow"></span>${B6('Delete', 'd', 'trash-2')}${B6('Done', 's')}</div></div><div class="blk">${M.p8cfgRow('Full team on a branch', 'Dev Team · ~/code/atlas · new worktree')}</div></div>`,
          'sp-col',
        ),
        w(
          420,
          'Конфигураций ещё нет.',
          `<div><div class="sec-h"><b>Run configurations</b></div><div class="emp6" style="padding:22px 16px;background:var(--bg3);border-radius:10px"><b>No configurations yet</b><span>A configuration names the folder, agent and options a new chat of this project starts with.</span><div class="row" style="margin-top:6px">${B6('New configuration', 's', 'plus')}</div></div></div>`,
          'sp-col',
        ),
      ],
    ],
    [
      'Вкладка Team',
      [
        w(
          680,
          'Команда в проекте: строки участников с пометкой, сколько настроек изменено для проекта; блоки только для этого проекта.',
          M.p8team(''),
          'sp-col',
        ),
        w(
          420,
          'Участник в проекте · Model: изменённая строка помечена проектом и стрелкой возврата; остальные — «Team».',
          M.p8sheet({ noClose: false, st: shSt }),
          '',
        ),
        w(
          420,
          'Участник в проекте · Role: текст команды только для чтения, своё поле — добавка для проекта.',
          `<div class="sht" style="${shSt}">${M.sheetHead('k', 'Kenji', `in <span style="color:var(--tx)">Atlas</span> · claude · opus`)}${M.shtTabs('Role')}<div class="sht-b"><div><div class="fl">Role<span class="p8-tag q">Team</span></div><div style="font-size:13px">Senior Engineer — makes the change</div></div><div><div class="fl">Instructions<span class="p8-tag q">Team</span></div><div style="font-size:13px;line-height:1.5;color:var(--tx2)">Make the smallest change that passes the full check. Say what you did not verify. Never push to main…</div><div style="margin-top:4px">${B6('Open full text', 'g', 'maximize-2')}</div></div><div><div class="fl">Extra instructions for Atlas<span class="p8-tag"><i style="background:${pcA}"></i>Atlas</span></div><div class="inp" style="min-height:84px">In Atlas, never edit the gateway client without Tess’s regression test in the same branch.</div><div class="p8-hint">Added after its own instructions in Atlas’s runs only.</div></div></div></div>`,
          '',
        ),
        w(
          600,
          'Переопределения других команд, которые проект сохранил, и проект без команды.',
          `<div style="display:flex;flex-direction:column;gap:16px"><div><div class="sec-h"><b>Kept overrides of other teams</b><span class="n">1</span></div><div class="blk"><div class="mrow"><span class="avs" style="--avs-ring:var(--bg3)">${M.av6('k')}${M.av6('t')}${M.av6('r')}</span><div class="grow" style="min-width:0"><div class="nm">Bug bash</div><div class="rl">3 settings changed for Atlas · not the default team now</div></div><span class="r">${B6('Remove', 'g')}</span></div></div></div><div class="emp6" style="padding:22px 16px;background:var(--bg3);border-radius:10px"><b>This project runs as one agent</b><span>Pick a team in Running to tune its members for Atlas here.</span></div></div>`,
          'sp-col',
        ),
      ],
    ],
  ];
  return g
    .map(
      ([h, list]) =>
        `<h3 class="sph">${h}</h3><div class="spx">${list.join('')}</div>`,
    )
    .join('');
};
