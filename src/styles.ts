import { css } from 'lit';

/**
 * Surfaces and texts follow the theme of Home Assistant. The state block has its own colours, those of Nova, with an ink
 * for each: `--rest` is the empty part of the gauge, `--fill` the full one.
 *
 * The card has one height for its settings: with commands or read-only, narrow or wide. The state block takes up what the
 * other parts leave, so that nothing moves on the dashboard when the charger changes state.
 */
export const styles = css`
  :host {
    --ink: var(--primary-text-color, #1d2529);
    --muted: var(--secondary-text-color, #566267);
    --line: var(--divider-color, #d9deda);
    --paper: var(--ha-card-background, var(--card-background-color, #fffefa));
    --lime: #c9f36a; --limeink: #26350c; --focus: #0a58d6;
    display: block;
  }
  * { box-sizing: border-box; min-width: 0; }
  ha-card { display: block; overflow: hidden; container-type: inline-size; color: var(--ink); font-size: 15px; line-height: 1.4; }
  button { font: inherit; color: inherit; cursor: pointer; }
  :focus-visible { outline: 3px solid var(--focus); outline-offset: 2px; }
  p, h2, h3, dl, dd, ul { margin: 0; padding: 0; }
  .num { font-variant-numeric: tabular-nums; }
  .label { font-size: 13px; color: var(--muted); }

  .body { display: flex; flex-direction: column; min-height: 490px; }
  .body.readonly { min-height: 376px; }
  .left { flex: 1; display: flex; flex-direction: column; }

  .state { position: relative; isolation: isolate; flex: 1; display: flex; flex-direction: column; padding: 4px 14px 12px; background: var(--rest); }
  .state.plain { background: var(--fill); }
  .ok { --rest: #ebf7cd; --fill: #c9f36a; color: #26350c; }
  .info { --rest: #e4eef5; --fill: #b9d5e8; color: #17384d; }
  .warn { --rest: #faf1dd; --fill: #efd199; color: #59451d; }
  .bad { --rest: #f6d7d2; --fill: #f6d7d2; color: #6b2821; }
  .idle { --rest: #f0efe9; --fill: #dad9d1; color: #1d2529; }
  .state.plain.idle { background: var(--rest); }
  .fill, .mark { position: absolute; inset: 0 auto 0 0; z-index: -1; }
  .fill { background: var(--fill); }
  .mark { border-inline-end: 2px dashed currentColor; opacity: .75; inset-block-end: 82px; }
  .head { display: flex; align-items: center; gap: 8px; min-height: 44px; }
  .head .icon { margin-inline-start: auto; }
  .logo { flex: none; width: 24px; border-radius: 6px; background: var(--limeink); color: var(--lime); font-size: 16px; font-weight: 850; line-height: 24px; text-align: center; }
  .name { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .plug { flex: none; display: inline-flex; align-items: center; gap: 5px; padding: 2px 10px 2px 7px; border: 1.5px solid currentColor; border-radius: 99px; font-size: 13px; font-weight: 650; }
  .plug.out { border-style: dashed; font-weight: 500; }
  .plug svg { width: 16px; height: 16px; }
  .icon { flex: none; display: flex; align-items: center; justify-content: center; gap: 4px; min-width: 44px; height: 44px; margin-inline-end: -10px; padding: 0 8px; border: 0; background: none; font-weight: 700; }
  svg { width: 22px; height: 22px; fill: currentColor; flex: none; }
  .label svg, .gauge svg { width: 15px; height: 15px; margin-inline-end: 4px; vertical-align: -3px; }
  .scene { position: absolute; z-index: -1; inset: auto 14px 56px auto; width: 72px; height: 72px; opacity: .16; }
  .scene.large { inset-block-end: 12px; width: 112px; height: 112px; opacity: .2; }
  .readonly .scene { width: 64px; height: 64px; inset-block-end: 52px; }
  .readonly .scene.large { width: 84px; height: 84px; inset-block-end: 12px; }
  .scene svg { width: 100%; height: 100%; }
  h2 { font-size: clamp(22px, 7.4cqi, 28px); font-weight: 700; line-height: 1.1; letter-spacing: -.02em; margin-bottom: 4px; overflow-wrap: anywhere; }
  .reason { font-size: 14px; font-weight: 550; line-height: 1.35; }
  .reason.wait { display: flex; gap: 8px; align-items: center; }
  .spin { width: 16px; height: 16px; border: 3px solid currentColor; border-right-color: transparent; border-radius: 50%; flex: none; }
  .foot { margin-top: auto; min-height: 70px; padding-top: 4px; display: flex; flex-wrap: wrap; justify-content: space-between; align-items: flex-end; gap: 4px 8px; }
  .power { font-size: 40px; font-weight: 750; line-height: 1; letter-spacing: -.03em; }
  .power small { font-size: 18px; letter-spacing: 0; }
  /* Its line stays while the current is not known: the power does not move. */
  .power .amps { display: block; margin-top: 6px; min-height: 1.15em; font-size: 17px; font-weight: 650; line-height: 1.15; letter-spacing: 0; }
  .gauge { margin-inline-start: auto; text-align: end; font-size: 18px; font-weight: 700; line-height: 1.2; }
  .gauge span { display: block; font-size: 13px; font-weight: 500; }

  .facts { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); }
  .facts div { padding: 7px 2px 7px 12px; }
  .facts dt { white-space: nowrap; }
  .facts div + div { border-inline-start: 1px solid var(--line); }
  .facts dd { font-size: clamp(15px, 5cqi, 18px); font-weight: 700; white-space: nowrap; }

  .controls { display: grid; gap: 8px; padding: 10px 14px 14px; border-top: 1px solid var(--line); }
  .pair { display: grid; grid-auto-flow: column; grid-auto-columns: minmax(0, 1fr); gap: 8px; }
  .tile { display: flex; align-items: center; gap: 9px; min-height: 46px; padding: 4px 6px 4px 9px; border: 1px solid var(--line); border-radius: 10px; background: none; text-align: start; line-height: 1.25; }
  button.tile { border-color: var(--muted); }
  .tile svg { width: 20px; height: 20px; opacity: .8; }
  .tile span { display: block; font-size: 13px; color: var(--muted); white-space: nowrap; }
  .tile b { display: block; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .action { display: flex; align-items: center; justify-content: center; gap: 6px; min-height: 46px; padding: 4px 8px; border: 1px solid var(--muted); border-radius: 10px; background: none; font-weight: 650; line-height: 1.2; }
  .action small { display: block; font-size: 13px; font-weight: 500; }
  .action.go { border-color: transparent; background: var(--lime); color: var(--limeink); font-weight: 750; }
  .action:disabled { opacity: .6; cursor: default; }

  .top { display: flex; justify-content: space-between; align-items: baseline; gap: 8px; }
  .top b { font-size: 17px; }
  .rows { gap: 4px; }
  .rows dd { font-weight: 700; }
  .slider { position: relative; padding-bottom: 18px; }
  .slider.bare { padding-bottom: 0; }
  input[type='range'] { display: block; width: 100%; height: 44px; margin: 0; accent-color: var(--ink); cursor: pointer; }
  .slider i { position: absolute; top: 33px; font-style: normal; font-size: 13px; color: var(--muted); padding-top: 7px; white-space: nowrap; transform: translateX(calc(var(--at) * -1%)); }
  .slider i::before { content: ''; position: absolute; top: 0; inset-inline-start: calc(var(--at) * 1%); width: 2px; height: 8px; background: currentColor; }
  .slider i.strong { color: var(--ink); font-weight: 700; }
  .fine { display: grid; grid-template-columns: 44px 1fr 44px; gap: 8px; }
  .fine .action { padding: 0; font-size: 20px; min-height: 44px; }

  @container (max-width: 345px) {
    .head { gap: 5px; }
    .plug { gap: 4px; padding-inline: 5px 7px; }
    .tile { gap: 5px; padding-inline: 7px 2px; }
    .tile svg { width: 18px; height: 18px; }
    .tile span { font-size: 12px; letter-spacing: -.025em; }
    .tile b { font-size: 14px; letter-spacing: -.03em; }
  }
  /* No room for both: the words stay. */
  @container (max-width: 300px) {
    .tile svg, .facts svg { display: none; }
  }
  @container (min-width: 600px) {
    .body { flex-direction: row; min-height: 312px; }
    .body.readonly { min-height: 262px; }
    .left { flex: 0 0 46%; }
    .left.alone { flex: 1; }
    .controls { flex: 1; align-content: space-between; border-top: 0; border-inline-start: 1px solid var(--line); }
    .readonly .controls { align-content: start; }
  }

  dialog { width: min(100% - 24px, 420px); max-height: 85vh; overflow: auto; overscroll-behavior: contain; padding: 0; border: 0; border-radius: 16px; background: var(--card-background-color, var(--paper)); color: var(--ink); font-size: 15px; line-height: 1.4; }
  dialog::backdrop { background: rgb(0 0 0 / .5); }
  .bar { position: sticky; top: 0; z-index: 1; display: flex; align-items: center; justify-content: space-between; padding: 6px 12px 0 16px; background: inherit; }
  .bar h3 { font-size: 19px; line-height: 1.2; }
  .panel { display: grid; gap: 14px; padding: 8px 16px calc(18px + env(safe-area-inset-bottom)); }
  .choices { display: grid; grid-template-columns: 1fr 1fr; gap: 6px; }
  .choices button { display: flex; align-items: center; justify-content: center; gap: 6px; min-height: 44px; border: 1px solid var(--muted); border-radius: 10px; background: none; font-weight: 650; }
  .choices.list { grid-template-columns: 1fr; }
  .choices.list button { justify-content: start; gap: 14px; padding: 8px 14px; text-align: start; }
  .choices small { display: block; font-size: 13px; font-weight: 500; }
  .choices button[aria-pressed='true'] { background: var(--ink); color: var(--card-background-color, #fffefa); border-color: var(--ink); }
  .tabs { display: grid; grid-template-columns: 1fr 1fr; border-bottom: 1px solid var(--line); }
  .tabs button { min-height: 54px; padding: 4px 4px 8px; border: 0; border-bottom: 3px solid transparent; background: none; text-align: start; font-weight: 650; line-height: 1.25; color: var(--muted); }
  .tabs button[aria-pressed='true'] { border-color: currentColor; color: var(--ink); }
  .tabs small { display: block; font-size: 13px; font-weight: 500; }
  .note { font-size: 14px; color: var(--muted); }
  section h4 { margin: 0 0 2px; font-size: 14px; }
  section dl { display: grid; grid-template-columns: 1fr auto; }
  section dt, section dd { padding: 7px 0; border-bottom: 1px solid var(--line); }
  section dt { color: var(--muted); padding-inline-end: 12px; }
  section dd { font-weight: 650; text-align: end; }
  section ul { list-style: none; }
  section li { padding: 5px 0; }
  .sr { position: absolute; width: 1px; height: 1px; overflow: hidden; clip-path: inset(50%); white-space: nowrap; }

  /* All the values without scrolling: in columns, and more of them on a low screen. */
  @media (min-width: 800px) {
    dialog.details { width: min(100% - 48px, 820px); max-height: 94vh; font-size: 14px; }
    .details .panel { display: block; columns: 2; column-gap: 32px; column-rule: 1px solid var(--line); padding-bottom: 8px; }
    .details section { break-inside: avoid; margin-bottom: 10px; }
    .details :is(dt, dd) { padding-block: 3px; }
    .details li { padding-block: 2px; }
  }
  @media (min-width: 1100px) and (max-height: 760px) {
    dialog.details { width: 1060px; }
    .details .panel { columns: 3; }
  }
  @media (max-width: 600px) {
    dialog { width: 100%; max-width: none; margin: auto 0 0; border-radius: 16px 16px 0 0; }
  }
  @media (prefers-reduced-motion: no-preference) {
    .fill { transition: width .4s; }
    .spin { animation: turn 1s linear infinite; }
  }
  @keyframes turn { to { transform: rotate(1turn); } }

  .dark { --lime: #b8e75a; --limeink: #1d2b0d; --focus: #7db4ff; }
  .dark .ok { --rest: #25331b; --fill: #46602a; color: #f0f3ef; }
  .dark .info { --rest: #1f3039; --fill: #335263; color: #c4e3f6; }
  .dark .warn { --rest: #352d1e; --fill: #614b27; color: #f5dca8; }
  .dark .bad { --rest: #4a2d2b; --fill: #4a2d2b; color: #f8c6be; }
  .dark .idle { --rest: #233034; --fill: #3a4b50; color: #f0f3ef; }
`;
