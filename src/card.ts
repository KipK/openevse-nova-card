import { LitElement, html, nothing, type PropertyValues, type TemplateResult } from 'lit';
import { CommandRunner, feedbackText, floor, type Command } from './commands.ts';
import { buildDetails } from './details.ts';
import type { Hass } from './ha.ts';
import { isFrench, Texts } from './i18n.ts';
import { icon, modeIcon, type IconName } from './icons.ts';
import { Arrivals, factor, Reader, type Range } from './reader.ts';
import { acceptsCommands, EntityTracker, isNova, MANUFACTURER, MODEL, novaDevices } from './registry.ts';
import { styles } from './styles.ts';
import { buildView, LIMIT_KEYS, limitValue, messageView, modeName, type LimitKind, type View } from './view.ts';

declare const __VERSION__: string;

export const CARD_TAG = 'openevse-nova-card';
const TYPE = `custom:${CARD_TAG}`;
/** Wait after the last arrow key before a value is sent: each key is a change of the slider. */
const KEY_DELAY_MS = 900;
const TEMPORARY_MINUTES: Range = { min: 5, max: 1440, step: 5, unit: 'min' };

interface CardConfig { type: string; device_id?: string }
type Dialog = 'mode' | 'boost' | 'limits' | 'details';
type LimitTab = 'stop' | 'slow';

const MAIN_CONTROLS = {
  pause: 'pause', stay_paused: 'pause', resume: 'resume', resume_unlimited: 'resume', badge_free: 'resume', badge_free_unlimited: 'resume',
  normal: 'mode', stopping: 'mode',
} as const;

const MAIN_ICONS = {
  pause: 'pause', stay_paused: 'pause', resume: 'resume', resume_unlimited: 'resume', badge_free: 'resume', badge_free_unlimited: 'resume',
  normal: 'normal', stopping: 'stop',
} as const;

const withoutFigures = (text: string) => text.replace(/\d/g, '');

const canStop = (view: View) => view.limitKinds.length > 0 || view.canClearLimit;
const clamp = (value: number, { min, max, step }: Range) => Math.min(max, Math.max(min, Math.round(value / step) * step));

export class NovaCard extends LitElement {
  static override styles = styles;
  static override properties = {
    hass: { attribute: false },
    config: { state: true },
    dialog: { state: true },
    drafts: { state: true },
    limitKind: { state: true },
    limitTab: { state: true },
  };

  hass?: Hass;
  private config?: CardConfig;
  private dialog: Dialog | null = null;
  /** Values that the user moves, until they are sent or the window closes. */
  private drafts: Record<string, number> = {};
  private limitKind: LimitKind | null = null;
  private limitTab: LimitTab | null = null;

  private readonly tracker = new EntityTracker(() => this.requestUpdate());
  private readonly runner = new CommandRunner(() => this.requestUpdate());
  private arrivals = new Arrivals();
  private reader?: Reader;
  private texts = new Texts('en');
  private ticker: ReturnType<typeof setTimeout> | undefined;
  private keyTimer: ReturnType<typeof setTimeout> | undefined;
  private byKey = false;
  /** The user holds the slider of the current limit, or has just used it. */
  private moving = false;
  private shown?: View;
  /** What a screen reader was told last. */
  private said = '';

  // ---------- Home Assistant ----------

  setConfig(config: CardConfig): void {
    if (config.device_id !== undefined && typeof config.device_id !== 'string') throw new Error('device_id must be a text');
    if (config.device_id !== this.config?.device_id) {
      this.runner.reset();
      this.arrivals = new Arrivals();
      this.dialog = null;
      this.dropAmps();
      this.drafts = {};
    }
    this.config = config;
  }

  /** Forgets a value that was being moved and not sent. */
  private dropAmps(): void {
    clearTimeout(this.keyTimer);
    this.moving = false;
    this.draft('current', undefined);
  }

  getCardSize(): number {
    return this.accepts() ? 10 : 6;
  }

  getGridOptions() {
    return { columns: 12, min_columns: 9, rows: 'auto' };
  }

  static getStubConfig(hass: Hass): Partial<CardConfig> {
    const devices = novaDevices(hass);
    return { device_id: devices.length === 1 ? devices[0]!.id : '' };
  }

  static getConfigForm() {
    // The form gives no language: take that of the page, which Home Assistant sets.
    const texts = new Texts(document.documentElement.lang || navigator.language);
    return {
      schema: [{
        name: 'device_id', required: true,
        selector: { device: { filter: { integration: 'mqtt', manufacturer: MANUFACTURER, model: MODEL } } },
      }],
      computeLabel: () => texts.t('editor.device'),
      computeHelper: () => texts.t('editor.help'),
    };
  }

  override connectedCallback(): void {
    super.connectedCallback();
    this.requestUpdate();
  }

  override disconnectedCallback(): void {
    super.disconnectedCallback();
    clearTimeout(this.ticker);
    this.tracker.stop();
    this.runner.reset();
    this.dialog = null;
    this.dropAmps();
    this.drafts = {};
  }

  private accepts(): boolean {
    return !this.hass || !this.config?.device_id || acceptsCommands(this.hass, this.config.device_id);
  }

  // ---------- Updates ----------

  protected override shouldUpdate(changed: PropertyValues): boolean {
    // Home Assistant sends a new `hass` for every entity of the house.
    if (changed.size !== 1 || !changed.has('hass')) return true;
    const before = changed.get('hass') as Hass | undefined;
    const now = this.hass;
    const index = this.tracker.index;
    if (!before || !now || !index) return true;
    return before.entities !== now.entities || before.devices !== now.devices || before.connected !== now.connected
      || before.locale !== now.locale || before.language !== now.language || before.themes !== now.themes
      || before.config !== now.config || [...index.values()].flat().some(id => before.states[id] !== now.states[id]);
  }

  protected override willUpdate(): void {
    const hass = this.hass;
    if (!hass || !this.config) return;
    this.texts = Texts.of(hass);
    if (hass.connected === false) this.tracker.stop();
    else this.tracker.update(hass, this.config.device_id ?? '');
    const index = this.tracker.index;
    this.reader = index ? new Reader(hass, index, Date.now(), this.arrivals) : undefined;
    if (this.reader && hass.connected !== false) this.runner.observe(this.reader);
    this.shown = this.view();
    // Without its slider, a value that was being moved must not leave, now or when the slider comes back.
    if (!this.canSetAmps && (this.moving || this.drafts['current'] !== undefined)) this.dropAmps();
    // Silent when only a figure changes: a remaining time would be read out every second.
    const said = `${this.shown.title}. ${this.reason(this.shown)}`;
    if (withoutFigures(said) !== withoutFigures(this.said)) this.said = said;
  }

  private get canSetAmps(): boolean {
    return this.shown?.ampRange != null && this.shown.chosenA !== null;
  }

  private reason(view: View): string {
    const feedback = view.facts && this.runner.feedback;
    return feedback ? feedbackText(feedback, this.texts, Date.now()) : view.reason;
  }

  private view(): View {
    const { hass, texts, reader } = this;
    const id = this.config?.device_id;
    if (!hass) return messageView(texts, 'loading');
    if (hass.connected === false) return messageView(texts, 'ha_lost');
    if (!id) return messageView(texts, 'choose');
    if (!isNova(hass.devices[id])) return messageView(texts, 'missing');
    if (!reader) return messageView(texts, 'loading');
    return buildView(reader, texts, Date.now(), hass.config?.time_zone);
  }

  protected override updated(): void {
    const dialog = this.renderRoot.querySelector('dialog');
    if (dialog && !dialog.open) dialog.showModal();
    // What the window was about is gone: do not open it again by surprise.
    if (!dialog && this.dialog) this.dialog = null;
    // Remaining times move on without a message from Nova.
    clearTimeout(this.ticker);
    const feedback = this.runner.feedback;
    const fast = this.shown?.ticking || (feedback?.phase === 'failed' && feedback.retryAtMs !== null);
    if (this.isConnected) this.ticker = setTimeout(() => this.requestUpdate(), fast ? 1000 : 20_000);
  }

  private send(command: Command): void {
    const { hass, reader, texts } = this;
    if (hass && reader && hass.connected !== false) this.runner.send(command, hass, reader, texts);
    this.close();
  }

  // ---------- Card ----------

  protected override render() {
    const view = this.shown;
    if (!this.config || !view) return nothing;
    const { hass, texts } = this;
    const device = this.config.device_id ? hass?.devices[this.config.device_id] : undefined;
    const name = device?.name_by_user || device?.name || 'OpenEVSE Nova';
    const accepts = this.accepts();
    const feedback = view.facts ? this.runner.feedback : null;
    const tone = feedback && feedback.phase !== 'pending' && view.tone !== 'bad' ? 'warn' : view.tone;
    const reason = this.reason(view);
    const { gauge } = view;
    const controls = this.renderControls(view, accepts);
    // A window about something that is gone closes with it.
    const dialog = this.dialog && this.renderDialog(this.dialog, view);
    return html`
      <ha-card class=${hass?.themes?.darkMode ? 'dark' : ''}>
        <div class="body ${accepts ? '' : 'readonly'}">
          <div class="left ${controls === nothing ? 'alone' : ''}">
            <div class="state ${tone} ${gauge?.percent == null ? 'plain' : ''}">
              ${gauge?.percent == null ? nothing : html`<div class="fill" style="width:${gauge.percent}%"></div>`}
              ${gauge?.mark == null ? nothing : html`<div class="mark" style="width:${gauge.mark}%"></div>`}
              <div class="scene ${gauge ? '' : 'large'}">${icon(view.scene)}</div>
              <div class="head">
                <span class="logo" aria-hidden="true">N</span>
                <span class="name">${name}</span>
                ${view.plugged === null ? nothing : html`<span class="plug ${view.plugged ? '' : 'out'}">
                  ${icon(view.plugged ? 'plugged' : 'unplugged')}${texts.t(view.plugged ? 'plug.in' : 'plug.out')}</span>`}
                ${view.facts ? html`
                  <button class="icon" aria-haspopup="dialog" @click=${() => this.open('details')}
                    aria-label=${texts.t('dialog.details') + (view.alerts ? `, ${this.alerts(view.alerts)}` : '')}>
                    ${view.alerts ? html`${icon('alert')}${view.alerts}` : icon('more')}
                  </button>` : nothing}
              </div>
              <div class="sr" aria-live="polite">${this.said}</div>
              <div>
                <h2>${view.title}</h2>
                ${feedback?.phase === 'pending' ? html`<p class="reason wait"><span class="spin"></span>${reason}</p>`
                  : reason ? html`<p class="reason">${reason}</p>` : nothing}
              </div>
              <div class="foot">
                ${this.renderPower(view)}
                ${gauge ? html`<p class="gauge num"><span>${icon(gauge.icon)}${gauge.label}</span>${gauge.text}</p>` : nothing}
              </div>
            </div>
            ${view.facts ? html`
              <dl class="facts num">
                ${(['energy', 'time'] as const).map(fact => html`
                  <div><dt class="label">${icon(fact)}${texts.t(`fact.${fact}`)}</dt><dd>${view.facts![fact]}</dd></div>`)}
              </dl>` : nothing}
          </div>
          ${controls}
        </div>
        ${dialog ? html`
          <dialog class=${this.dialog!} aria-labelledby="title" @close=${this.close} @click=${this.onBackdrop}>
            <div class="bar">
              <h3 id="title">${texts.t(`dialog.${this.dialog!}`)}</h3>
              <button class="icon" aria-label=${texts.t('dialog.close')} @click=${this.close}>${icon('close')}</button>
            </div>
            <div class="panel">${dialog}</div>
          </dialog>` : nothing}
      </ha-card>`;
  }

  /** The power, and under it the measured current. "kW" says the first on screen. */
  private renderPower({ powerW, currentA }: View): TemplateResult | typeof nothing {
    const { texts } = this;
    if (powerW === null && currentA === null) return nothing;
    const current = currentA === null ? nothing : html`<span class="sr">${texts.t('detail.current')} </span>${texts.amps(currentA)}`;
    return html`<p class="power num">
      <span class="sr">${texts.t('detail.power')} </span>${powerW === null ? '—' : texts.number(powerW / 1000, 1)} <small>kW</small>
      <span class="amps">${current}</span></p>`;
  }

  private alerts(count: number): string {
    return this.texts.t(count === 1 ? 'alerts.one' : 'alerts.other', { count });
  }

  private renderControls(view: View, accepts: boolean): TemplateResult | typeof nothing {
    const { texts } = this;
    const chosen = view.chosenA === null ? '—' : texts.amps(view.chosenA);
    if (!accepts) {
      if (!view.facts) return nothing;
      const rows = [[texts.t('amp.chosen'), chosen]];
      if (view.mode !== null) rows.push([texts.t('tile.mode'), modeName(texts, view.mode)]);
      if (view.limit) rows.push([texts.t('tile.limit'), view.limit.text]);
      if (view.slow) rows.push([texts.t('detail.temporary'), view.slow.text]);
      return html`<dl class="controls rows num">${rows.map(([label, value]) => html`<div class="top"><dt class="label">${label}</dt><dd>${value}</dd></div>`)}</dl>`;
    }
    const { ampRange, main, boost } = view;
    const mode = view.modes.length > 0 && view.mode !== null;
    const limits = canStop(view) || view.canSlow;
    if (!ampRange && !mode && !limits && !main && !boost) return nothing;
    return html`<div class="controls">
      ${ampRange && this.canSetAmps ? this.renderAmps(view, ampRange) : html`<div class="pair">${this.tile(texts.t('amp.chosen'), chosen)}</div>`}
      <div class="pair">
        ${mode ? this.tile(texts.t('tile.mode'), modeName(texts, view.mode!), { dialog: 'mode', icon: modeIcon(view.mode!) }) : nothing}
        ${limits ? this.tile(texts.t('tile.limits'), view.limitsText, { dialog: 'limits', icon: view.limitsIcon }) : nothing}
      </div>
      ${main || boost ? html`<div class="pair">
        ${main ? html`<button class="action ${view.boostFirst ? '' : 'go'}" ?disabled=${main === 'stopping' || this.runner.busy(MAIN_CONTROLS[main])}
          @click=${() => this.onMain(main)}>${icon(MAIN_ICONS[main])}<span>${texts.t(`action.${main}`)}</span></button>` : nothing}
        ${boost === 'on' ? html`<button class="action" ?disabled=${this.runner.busy('boost')}
          @click=${() => this.send({ kind: 'stop_boost' })}>${icon('stop')}<span>${texts.t('boost.stop')}<small>${view.boostLeft}</small></span></button>` : nothing}
        ${boost === 'offer' ? html`<button class="action ${view.boostFirst ? 'go' : ''}" aria-haspopup="dialog" ?disabled=${this.runner.busy('boost')}
          @click=${() => this.open('boost')}>${icon('boost')}<span>${texts.t('boost.name')}</span></button>` : nothing}
      </div>` : nothing}
    </div>`;
  }

  private tile(label: string, value: string, opens?: { dialog: Dialog; icon: IconName }): TemplateResult {
    const content = html`<div><span>${label}</span><b class="num">${value}</b></div>`;
    return opens ? html`<button class="tile" aria-haspopup="dialog" @click=${() => this.open(opens.dialog)}>${icon(opens.icon)}${content}</button>`
      : html`<div class="tile">${content}</div>`;
  }

  private renderAmps(view: View, range: Range): TemplateResult {
    const { texts, runner } = this;
    // Until Nova answers, the slider stays where the user left it: the state line says that it is only asked.
    const waiting = runner.busy('current');
    const stored = this.reader?.shown('current_limit') ?? range.min;
    const value = this.drafts['current'] ?? stored;
    if (!waiting && this.drafts['current'] !== undefined && !this.moving) queueMicrotask(() => this.draft('current', undefined));
    const show = (amount: number) => `${texts.number(amount, 1)} ${range.unit}`;
    const allowed = view.allowedA === null ? null : view.allowedA / factor(range.unit);
    const at = allowed === null ? 0 : (allowed - range.min) / (range.max - range.min) * 100;
    return html`<div>
      <div class="top"><label class="label" for="current">${texts.t('amp.chosen')}</label><b class="num">${show(value)}</b></div>
      <div class="slider">
        <input type="range" id="current" min=${range.min} max=${range.max} step=${range.step} .value=${String(value)}
          aria-valuetext=${show(value)}
          @pointerdown=${() => { this.byKey = false; }} @keydown=${() => { this.byKey = true; }}
          @input=${(event: Event) => { this.moving = true; this.draft('current', this.amount(event)); }}
          @change=${this.onAmps} @blur=${this.onAmpsBlur} @pointerup=${() => setTimeout(() => this.flushAmps())} @pointercancel=${this.dropAmps}>
        ${allowed === null || at < 0 ? nothing : this.markAt(at, texts.t('amp.allowed', { current: show(allowed) }), true)}
        ${at > 55 ? nothing : this.markAt(100, texts.t('amp.max', { current: show(range.max) }))}
      </div>
    </div>`;
  }

  /** A mark under a slider, on the scale of its thumb, which is 16 px wide. */
  private markAt(percent: number, text: string, strong = false): TemplateResult {
    return html`<i class=${strong ? 'strong' : ''} style="left:calc(8px + (100% - 16px) * ${percent / 100});--at:${percent}">${text}</i>`;
  }

  private amount(event: Event): number {
    return Number((event.target as HTMLInputElement).value);
  }

  private draft(name: string, value: number | undefined): void {
    const { [name]: _, ...rest } = this.drafts;
    this.drafts = value === undefined ? rest : { ...rest, [name]: value };
  }

  /** The user released the slider, or pressed a key on it. */
  private onAmps(): void {
    clearTimeout(this.keyTimer);
    if (this.byKey) this.keyTimer = setTimeout(() => this.flushAmps(), KEY_DELAY_MS);
    else this.flushAmps();
  }

  private onAmpsBlur(): void {
    // A finger still on the slider has released nothing.
    if (this.byKey) this.flushAmps();
  }

  private flushAmps(): void {
    clearTimeout(this.keyTimer);
    const value = this.drafts['current'];
    if (!this.moving) return;
    this.moving = false;
    if (value !== undefined) this.send({ kind: 'current', value });
    this.requestUpdate();
  }

  private onMain(action: NonNullable<View['main']>): void {
    if (action === 'normal') this.send({ kind: 'mode', mode: 'normal' });
    else if (action === 'pause' || action === 'stay_paused') this.send({ kind: 'pause' });
    else if (action !== 'stopping') this.send({ kind: 'resume' });
  }

  // ---------- Windows ----------

  private open(dialog: Dialog): void {
    this.drafts = {};
    this.limitKind = null;
    this.limitTab = null;
    this.dialog = dialog;
  }

  private close(): void {
    this.renderRoot.querySelector('dialog')?.close();
    this.dialog = null;
  }

  private onBackdrop(event: MouseEvent): void {
    if (event.target === event.currentTarget) this.close();
  }

  private renderDialog(dialog: Dialog, view: View): TemplateResult | null {
    switch (dialog) {
      case 'details': return view.facts ? this.renderDetails() : null;
      case 'mode': return view.modes.length ? this.renderModes(view) : null;
      case 'boost': return view.boost === 'offer' ? this.renderBoost(view) : null;
      case 'limits': return canStop(view) || view.canSlow ? this.renderLimits(view) : null;
    }
  }

  private renderModes(view: View): TemplateResult {
    const { texts } = this;
    return html`<div class="choices list">
      ${view.modes.map(mode => html`<button aria-pressed=${mode === view.mode ? 'true' : 'false'} ?disabled=${this.runner.busy('mode')}
        @click=${() => mode === view.mode ? this.close() : this.send({ kind: 'mode', mode })}>
        ${icon(modeIcon(mode))}<span>${modeName(texts, mode)}<small>${texts.code('mode_help', mode) ?? ''}</small></span></button>`)}
    </div>`;
  }

  /** A slider with a button on each side, for a value sent by a separate button. */
  private renderAmount(name: string, label: string, range: Range, start: number, format: (value: number) => string, mark?: TemplateResult): TemplateResult {
    const value = this.picked(name, range, start);
    const step = (by: number) => () => this.draft(name, clamp(value + by * range.step, range));
    const { texts } = this;
    return html`<div>
      <div class="top"><label class="label" for=${name}>${label}</label><b class="num">${format(value)}</b></div>
      <div class="fine">
        <button class="action" aria-label=${texts.t('limit.decrease', { name: label })} ?disabled=${value <= range.min} @click=${step(-1)}>−</button>
        <div class="slider ${mark ? '' : 'bare'}">
          <input type="range" id=${name} min=${range.min} max=${range.max} step=${range.step} .value=${String(value)} aria-valuetext=${format(value)}
            @input=${(event: Event) => this.draft(name, this.amount(event))}>
          ${mark ?? nothing}
        </div>
        <button class="action" aria-label=${texts.t('limit.increase', { name: label })} ?disabled=${value >= range.max} @click=${step(1)}>+</button>
      </div>
    </div>`;
  }

  private picked(name: string, range: Range, start: number): number {
    return clamp(this.drafts[name] ?? start, range);
  }

  private renderBoost(view: View): TemplateResult {
    const { texts } = this;
    const entity = this.reader!.range('boost_time')!;
    const range = { ...entity, min: floor('boost', entity.min, entity.step, entity.unit) };
    const start = 7200 / factor(range.unit);
    return html`
      <p>${texts.t(view.limit?.reached ? 'boost.line_reached' : 'boost.line')}</p>
      ${this.renderAmount('boost', texts.t('limit.duration'), range, start, value => texts.duration(value * factor(range.unit)))}
      <div class="pair">
        <button class="action go" @click=${() => this.send({ kind: 'boost', value: this.picked('boost', range, start) })}>${texts.t('boost.start')}</button>
        ${this.reader!.writable('boost_until_unplugged', 'button')
          ? html`<button class="action" @click=${() => this.send({ kind: 'boost_unplug' })}>${texts.t('boost.unplug')}</button>` : nothing}
      </div>`;
  }

  /** One window for the limit that stops the charge and for the one that lowers the current: both can be in force. */
  private renderLimits(view: View): TemplateResult {
    const { texts } = this;
    const tabs: { id: LimitTab; now: string | undefined }[] = [];
    if (canStop(view)) tabs.push({ id: 'stop', now: this.reader!.has('session_limit_kind') && this.reader!.code('session_limit_kind') === null ? '—' : view.limit?.target });
    if (view.canSlow) tabs.push({ id: 'slow', now: view.slow?.text });
    const wanted = this.limitTab ?? (view.slow && !view.limit ? 'slow' : 'stop');
    const shown = (tabs.find(({ id }) => id === wanted) ?? tabs[0]!).id;
    return html`
      <div class="tabs" role="group" aria-label=${texts.t('limits.choose')}>
        ${tabs.map(({ id, now }) => html`<button aria-pressed=${id === shown ? 'true' : 'false'} @click=${() => { this.limitTab = id; }}>
          ${texts.t(`limits.${id}`)}<small class="num">${now ?? texts.t('tile.none')}</small></button>`)}
      </div>
      ${shown === 'stop' ? this.renderStop(view) : this.renderSlow(view)}`;
  }

  private renderStop(view: View): TemplateResult {
    const { texts } = this;
    const reader = this.reader!;
    const kinds = view.limitKinds;
    const kind = [this.limitKind, view.limit?.kind].find(one => one && kinds.includes(one)) ?? kinds[0];
    const remove = view.canClearLimit
      ? html`<button class="action" ?disabled=${this.runner.busy('limit')} @click=${() => this.send({ kind: 'clear_limit' })}>${texts.t('limit.remove')}</button>` : nothing;
    if (!kind) return html`<div class="pair">${remove}</div>`;
    const key = LIMIT_KEYS[kind];
    const entity = reader.range(key)!;
    const range = { ...entity, min: floor(kind, entity.min, entity.step, entity.unit) };
    const usual = { energy: 10 / factor(range.unit), time: 7200 / factor(range.unit), soc: 80, range: 300 }[kind];
    const start = (view.limit?.kind === kind && reader.shown(key)) || usual;
    const car = kind === 'soc' ? reader.number('vehicle_charge_limit') : null;
    const carText = car === null ? '' : `${texts.number(car)} %`;
    const value = this.picked(kind, range, start);
    return html`
      <div class="choices" role="group" aria-label=${texts.t('limit.kind')}>
        ${kinds.map(one => html`<button aria-pressed=${one === kind ? 'true' : 'false'} @click=${() => { this.limitKind = one; }}>${icon(one)}${texts.t(`limit.${one}`)}</button>`)}
      </div>
      ${this.renderAmount(kind, texts.t(`limit.${kind}`), range, start, amount => limitValue(texts, kind, amount, range.unit),
        car === null || car < range.min || car > range.max ? undefined
          : this.markAt((car - range.min) / (range.max - range.min) * 100, texts.t('limit.car', { value: carText })))}
      ${car !== null && value > car ? html`<p class="note">${texts.t('limit.car_stops', { value: carText })}</p>` : nothing}
      ${kind === 'energy' || kind === 'time' ? html`<p class="note">${texts.t('limit.from_now')}</p>` : nothing}
      <div class="pair">
        <button class="action go" ?disabled=${this.runner.busy('limit')} @click=${() => this.send({ kind: 'limit', limit: kind, value })}>${texts.t('limit.apply')}</button>
        ${remove}
      </div>`;
  }

  private renderSlow(view: View): TemplateResult {
    const { texts } = this;
    const amps = view.ampRange!;
    const start = view.slow ? view.slow.amps / factor(amps.unit) : (amps.min + amps.max) / 2;
    return html`
      ${this.renderAmount('temporary', texts.t('limit.current'), amps, start, value => `${texts.number(value, 1)} ${amps.unit}`)}
      ${this.renderAmount('minutes', texts.t('limit.duration'), TEMPORARY_MINUTES, 120, value => texts.duration(value * 60))}
      <div class="pair">
        <button class="action go" ?disabled=${this.runner.busy('temporary')} @click=${() => this.send({
          kind: 'temporary', amps: this.picked('temporary', amps, start) * factor(amps.unit), seconds: this.picked('minutes', TEMPORARY_MINUTES, 120) * 60,
        })}>${texts.t('limit.apply')}</button>
        ${view.slow ? html`<button class="action" ?disabled=${this.runner.busy('temporary')}
          @click=${() => this.send({ kind: 'clear_temporary' })}>${texts.t('limit.remove')}</button>` : nothing}
      </div>`;
  }

  private renderDetails(): TemplateResult {
    const { texts } = this;
    return html`
      ${buildDetails(this.reader!, texts).map(section => html`<section>
        <h4>${section.title}</h4>
        ${section.items?.length ? html`<ul class="num">${section.items.map(item => html`<li>${item}</li>`)}</ul>` : nothing}
        ${section.rows.length ? html`<dl class="num">${section.rows.map(([label, value]) => html`<dt>${label}</dt><dd>${value}</dd>`)}</dl>` : nothing}
        ${section.note ? html`<p class="note">${section.note}</p>` : nothing}
      </section>`)}`;
  }
}

if (!customElements.get(CARD_TAG)) {
  customElements.define(CARD_TAG, NovaCard);
  const page = window as unknown as { customCards?: object[] };
  (page.customCards ??= []).push({
    type: CARD_TAG,
    name: 'OpenEVSE Nova',
    description: new Texts(isFrench(document.documentElement.lang || navigator.language) ? 'fr' : 'en').t('card.description'),
    preview: true,
    documentationURL: 'https://github.com/KipK/openevse-nova-card',
    getEntitySuggestion: (hass: Hass, entityId: string) => {
      const id = hass.entities[entityId]?.device_id;
      return id && isNova(hass.devices[id]) ? { config: { type: TYPE, device_id: id } } : null;
    },
  });
  console.info(`OpenEVSE Nova Card ${__VERSION__}`);
}
