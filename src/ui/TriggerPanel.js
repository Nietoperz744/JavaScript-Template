import {
  BUILTIN_SOUNDS,
  LIGHTING_CUSTOM_FIELDS,
  LIGHTING_PRESETS,
  PLAYER_STATS,
  SCENE_LIGHT_ACTIONS,
  TRIGGER_MODES,
  applyTriggerAppearance,
  describeTrigger,
  listAudioClips,
  normalizeTrigger,
  saveAudioClip,
} from '../world/triggers.js';

const SOUND_ACTIONS = [
  ['play', 'Play sound'],
  ['music', 'Change music'],
  ['stop', 'Stop music'],
];

const OBJECT_ACTIONS = [
  ['toggle', 'Toggle'],
  ['show', 'Show'],
  ['hide', 'Hide'],
];

/**
 * The Trigger editor: a dialog modelled on the Material Manager. Triggers are
 * listed on the left; the right side switches between the four action modes and
 * only shows the fields that mode needs.
 */
export class TriggerPanel {
  constructor({ editor }) {
    this.editor = editor;
    this.selectedId = null;
    this.clips = [];
    this.openCustom = null;

    this.element = document.createElement('div');
    this.element.className = 'trigger-dialog';
    this.element.hidden = true;
    this.element.innerHTML = `
      <div class="trigger-dialog-card" role="dialog" aria-label="Trigger editor">
        <header class="panel-header">
          <span>TRIGGER EDITOR</span>
          <span class="trigger-dialog-count"></span>
          <button class="trigger-dialog-close" type="button" title="Close">✕</button>
        </header>
        <div class="trigger-create-bar">
          <button class="material-btn primary trigger-create" type="button" data-create="sound" title="Add a new trigger volume to the world">+ CREATE TRIGGER</button>
          <button class="material-btn primary trigger-create" type="button" data-create="teleport" title="Add a teleport trigger with a red entry point to the world">+ CREATE TELEPORT</button>
          <span class="trigger-create-hint">Nothing is added until you press a Create button.</span>
        </div>
        <div class="trigger-dialog-body">
          <div class="trigger-list" role="listbox" aria-label="Triggers"></div>
          <div class="trigger-detail"></div>
        </div>
        <footer class="trigger-dialog-footer">
          <span class="material-hint">A trigger runs once each time the player walks into its area. Turn on FIRE ONCE to make it run a single time per play session. Resize the volume with the Scale tool.</span>
        </footer>
      </div>
    `;
    this.card = this.element.querySelector('.trigger-dialog-card');
    this.list = this.element.querySelector('.trigger-list');
    this.detail = this.element.querySelector('.trigger-detail');
    this.count = this.element.querySelector('.trigger-dialog-count');

    this.soundInput = document.createElement('input');
    this.soundInput.type = 'file';
    this.soundInput.accept = 'audio/*';
    this.soundInput.hidden = true;
    this.element.appendChild(this.soundInput);

    this.soundInput.addEventListener('change', async () => {
      const file = this.soundInput.files?.[0];
      this.soundInput.value = '';
      if (!file) return;
      try {
        const record = await saveAudioClip({ name: file.name.replace(/\.[^.]+$/, ''), blob: file });
        this.clips = await listAudioClips();
        const placement = this.current();
        if (placement) {
          placement.trigger = normalizeTrigger(placement.trigger);
          placement.trigger.sound.clip = record.id;
          placement.trigger.sound.name = record.name;
          placement.trigger.sound.action = 'play';
          this.commit();
        }
      } catch (error) {
        console.error('[Trigger] Could not import the sound.', error);
      }
      this.render();
    });

    this.bind();
  }

  bind() {
    this.element.querySelector('.trigger-dialog-close').addEventListener('click', () => this.close());
    this.element.addEventListener('pointerdown', (event) => {
      if (event.target === this.element) this.close();
    });
    document.addEventListener('keydown', (event) => {
      if (event.key === 'Escape' && !this.element.hidden) {
        event.stopPropagation();
        this.close();
      }
    }, true);

    // The only place a trigger is created from: addTrigger reopens this panel on the new one.
    this.element.querySelectorAll('.trigger-create').forEach((button) => {
      button.addEventListener('click', () => this.editor.addTrigger(button.dataset.create));
    });

    this.list.addEventListener('click', (event) => {
      const row = event.target.closest('.trigger-list-row');
      if (!row) return;
      this.selectedId = row.dataset.triggerId;
      const placement = this.current();
      if (placement) this.editor.select(placement);
      this.render();
    });
  }

  mount(container) {
    container.append(this.element);
  }

  triggers() {
    return this.editor.placements.filter((item) => item.isTrigger);
  }

  current() {
    return this.triggers().find((item) => item.id === this.selectedId) ?? null;
  }

  open(placementId = null) {
    const list = this.triggers();
    if (placementId && list.some((item) => item.id === placementId)) this.selectedId = placementId;
    if (!this.current()) this.selectedId = list[0]?.id ?? null;
    this.element.hidden = false;
    this.clips = [];
    this.render();
    listAudioClips().then((clips) => {
      this.clips = clips;
      if (!this.element.hidden) this.render();
    });
  }

  close() {
    this.element.hidden = true;
    if (this.previewedLighting) {
      this.previewedLighting = false;
      this.editor.applyLightingSettings(this.editor.serviceSettings.lighting);
    }
  }

  commit() {
    this.editor.persist();
    this.editor.refreshExplorer();
    this.editor.syncProperties();
    const placement = this.current();
    if (!placement) return;
    const summary = describeTrigger(placement.trigger, this.editor.placements);
    const headline = this.detail.querySelector('.trigger-head-event');
    if (headline) headline.textContent = summary;
    const tag = this.list.querySelector('.trigger-list-row.active .trigger-list-tag');
    if (tag) tag.textContent = summary;
  }

  render() {
    const list = this.triggers();
    this.count.textContent = `${list.length} ${list.length === 1 ? 'TRIGGER' : 'TRIGGERS'}`;
    this.list.replaceChildren(...(list.length ? list.map((placement) => {
      const row = document.createElement('button');
      row.type = 'button';
      row.className = 'trigger-list-row';
      if (placement.id === this.selectedId) row.classList.add('active');
      row.dataset.triggerId = placement.id;
      row.innerHTML = `
        <span class="trigger-list-mark"></span>
        <span class="trigger-list-body">
          <span class="trigger-list-name">${escapeHtml(placement.name || 'Trigger')}</span>
          <span class="trigger-list-tag">${escapeHtml(describeTrigger(placement.trigger, this.editor.placements))}</span>
        </span>
      `;
      return row;
    }) : [this.emptyRow()]));
    this.renderDetail();
  }

  emptyRow() {
    const empty = document.createElement('p');
    empty.className = 'trigger-list-empty';
    empty.textContent = 'No triggers yet. Press CREATE TRIGGER above to add one.';
    return empty;
  }

  renderDetail() {
    const placement = this.current();
    this.detail.replaceChildren();
    if (!placement) {
      const hint = document.createElement('p');
      hint.className = 'trigger-empty';
      hint.textContent = 'Press CREATE TRIGGER to add a trigger volume, then configure what happens when the player steps inside.';
      this.detail.appendChild(hint);
      return;
    }

    placement.trigger = normalizeTrigger(placement.trigger);
    const trigger = placement.trigger;

    const head = document.createElement('div');
    head.className = 'trigger-head';
    head.innerHTML = `
      <span class="trigger-head-name">${escapeHtml(placement.name || 'Trigger')}</span>
      <span class="trigger-head-event">${escapeHtml(describeTrigger(trigger, this.editor.placements))}</span>
    `;
    this.detail.appendChild(head);

    const modes = document.createElement('div');
    modes.className = 'trigger-modes';
    for (const mode of TRIGGER_MODES) {
      const button = document.createElement('button');
      button.type = 'button';
      button.className = 'trigger-mode';
      if (mode.id === trigger.mode) button.classList.add('active');
      button.textContent = mode.label;
      button.addEventListener('click', () => {
        trigger.mode = mode.id;
        applyTriggerAppearance(placement.root, mode.id);
        // A teleport trigger always has somewhere to land, so create the red
        // entry point the first time the mode is chosen.
        if (mode.id === 'teleport' && !trigger.teleport.entryId) {
          trigger.teleport.entryId = this.editor.addEntryPointNear(placement).id;
        }
        this.commit();
        this.render();
      });
      modes.appendChild(button);
    }
    this.detail.appendChild(modes);

    const mode = TRIGGER_MODES.find((entry) => entry.id === trigger.mode) ?? TRIGGER_MODES[0];
    const hint = document.createElement('p');
    hint.className = 'trigger-mode-hint';
    hint.textContent = mode.hint;
    this.detail.appendChild(hint);

    const fields = document.createElement('div');
    fields.className = 'trigger-fields';
    this.detail.appendChild(fields);

    // Delay applies to every mode: 10 waits ten seconds before running.
    const delayInput = document.createElement('input');
    delayInput.type = 'number';
    delayInput.className = 'trigger-number';
    delayInput.min = '0';
    delayInput.max = '300';
    delayInput.step = '1';
    delayInput.value = String(trigger.delay ?? 0);
    delayInput.addEventListener('change', () => {
      trigger.delay = clamp(Number(delayInput.value) || 0, 0, 300);
      this.commit();
    });
    fields.appendChild(this.row('Delay (s)', delayInput));

    if (trigger.mode === 'sound') this.renderSound(fields, trigger);
    else if (trigger.mode === 'value') this.renderValue(fields, trigger);
    else if (trigger.mode === 'object') this.renderObject(fields, trigger);
    else if (trigger.mode === 'interact') this.renderInteract(fields, trigger);
    else if (trigger.mode === 'animation') this.renderAnimation(fields, trigger);
    else if (trigger.mode === 'teleport') this.renderTeleport(fields, trigger);
    else this.renderScene(fields, trigger);

    const onceLine = document.createElement('label');
    onceLine.className = 'trigger-check';
    const checkbox = document.createElement('input');
    checkbox.type = 'checkbox';
    checkbox.checked = Boolean(trigger.once);
    checkbox.addEventListener('change', () => {
      trigger.once = checkbox.checked;
      this.commit();
    });
    const onceLabel = document.createElement('span');
    onceLabel.textContent = 'FIRE ONCE';
    const onceHint = document.createElement('small');
    onceHint.textContent = 'Otherwise it runs every time the player enters the area.';
    onceLine.append(checkbox, onceLabel, onceHint);
    this.detail.appendChild(onceLine);
  }

  renderSound(container, trigger) {
    const sound = trigger.sound;
    container.appendChild(this.row('Action', this.select(SOUND_ACTIONS, sound.action, (value) => {
      sound.action = value;
      const pool = BUILTIN_SOUNDS.filter((entry) => (value === 'music' ? entry.kind === 'music' : entry.kind === 'sound'));
      const validBuiltin = pool.some((entry) => entry.id === sound.clip);
      const validClip = this.clips.some((clip) => clip.id === sound.clip);
      if (value !== 'stop' && !validBuiltin && !validClip && pool[0]) {
        sound.clip = pool[0].id;
        sound.name = pool[0].label;
      }
      this.commit();
      this.render();
    })));

    if (sound.action === 'stop') return;

    const builtins = BUILTIN_SOUNDS.filter((entry) => (sound.action === 'music' ? entry.kind === 'music' : entry.kind === 'sound'));
    const options = [
      ...builtins.map((entry) => [entry.id, entry.label]),
      ...this.clips.map((clip) => [clip.id, `${clip.name} (imported)`]),
    ];
    const known = options.some(([value]) => value === sound.clip);
    if (!known) options.unshift([sound.clip, `${sound.name || 'Missing sound'} (missing)`]);

    const select = this.select(options, sound.clip, (value) => {
      sound.clip = value;
      const builtin = BUILTIN_SOUNDS.find((entry) => entry.id === value);
      sound.name = builtin?.label ?? this.clips.find((clip) => clip.id === value)?.name ?? 'Sound';
      this.commit();
      this.render();
    });
    container.appendChild(this.row('Sound', select));

    const tools = document.createElement('div');
    tools.className = 'trigger-inline';
    const importButton = document.createElement('button');
    importButton.type = 'button';
    importButton.className = 'material-btn';
    importButton.textContent = 'IMPORT AUDIO';
    importButton.addEventListener('click', () => this.soundInput.click());
    const testButton = document.createElement('button');
    testButton.type = 'button';
    testButton.className = 'material-btn';
    testButton.textContent = 'TEST';
    testButton.addEventListener('click', () => {
      const engine = this.editor.triggers?.audio;
      if (!engine) return;
      if (sound.action === 'music') engine.playMusic(sound.clip, sound.volume);
      else engine.playSound(sound.clip, sound.volume);
    });
    tools.append(importButton, testButton);
    container.appendChild(tools);

    this.customizeBlock(container, trigger, 'sound', (body) => {
      body.appendChild(this.checkField(
        '3D SOUND',
        'Play from the trigger\'s position so it pans and bounces off nearby walls. Off plays it flat in your ears.',
        sound.spatial !== false,
        (checked) => {
          sound.spatial = checked;
          this.commit();
        },
      ));
      const pitchRow = document.createElement('label');
      pitchRow.className = 'trigger-field';
      const pitchLabel = document.createElement('span');
      pitchLabel.textContent = 'Pitch';
      const pitchLine = document.createElement('div');
      pitchLine.className = 'trigger-range';
      const pitchRange = document.createElement('input');
      pitchRange.type = 'range';
      pitchRange.min = '50';
      pitchRange.max = '200';
      pitchRange.step = '5';
      pitchRange.value = String(Math.round((sound.pitch ?? 1) * 100));
      const pitchValue = document.createElement('span');
      pitchValue.className = 'trigger-range-value';
      pitchValue.textContent = `${pitchRange.value}%`;
      pitchRange.addEventListener('input', () => {
        sound.pitch = Number(pitchRange.value) / 100;
        pitchValue.textContent = `${pitchRange.value}%`;
        this.commit();
      });
      pitchLine.append(pitchRange, pitchValue);
      pitchRow.append(pitchLabel, pitchLine);
      body.appendChild(pitchRow);
      const pitchNote = document.createElement('p');
      pitchNote.className = 'trigger-note';
      pitchNote.textContent = '100% is the original sound. Lower pitches deepen it, higher pitches speed it up.';
      body.appendChild(pitchNote);
    });

    const volumeRow = document.createElement('label');
    volumeRow.className = 'trigger-field';
    const label = document.createElement('span');
    label.textContent = 'Volume';
    const line = document.createElement('div');
    line.className = 'trigger-range';
    const range = document.createElement('input');
    range.type = 'range';
    range.min = '0';
    range.max = '100';
    range.step = '1';
    range.value = String(Math.round(sound.volume * 100));
    const value = document.createElement('span');
    value.className = 'trigger-range-value';
    value.textContent = `${Math.round(sound.volume * 100)}%`;
    range.addEventListener('input', () => {
      sound.volume = Number(range.value) / 100;
      value.textContent = `${range.value}%`;
      this.commit();
    });
    line.append(range, value);
    volumeRow.append(label, line);
    container.appendChild(volumeRow);
  }

  renderValue(container, trigger) {
    const value = trigger.value;
    const stat = PLAYER_STATS.find((entry) => entry.id === value.stat) ?? PLAYER_STATS[0];

    const statSelect = this.select(PLAYER_STATS.map((entry) => [entry.id, entry.label]), value.stat, (next) => {
      value.stat = next;
      const target = PLAYER_STATS.find((entry) => entry.id === next) ?? PLAYER_STATS[0];
      value.amount = target.value;
      this.commit();
      this.render();
    });
    container.appendChild(this.row('Value', statSelect));

    container.appendChild(this.row('Operation', this.select(
      [['set', 'Set to'], ['add', 'Add / subtract']],
      value.operation,
      (next) => {
        value.operation = next;
        this.commit();
      },
    )));

    const amountInput = document.createElement('input');
    amountInput.type = 'number';
    amountInput.min = String(stat.min);
    amountInput.max = String(stat.max);
    amountInput.step = String(stat.step);
    amountInput.value = String(value.amount);
    amountInput.addEventListener('change', () => {
      const min = value.operation === 'add' ? -stat.max : stat.min;
      value.amount = clamp(Number(amountInput.value) || 0, min, stat.max);
      amountInput.value = String(value.amount);
      this.commit();
    });
    container.appendChild(this.row(stat.unit ? `Amount (${stat.unit})` : 'Amount', amountInput));

    this.customizeBlock(container, trigger, 'value', (body) => {
      body.appendChild(this.checkField(
        'REVERT ON EXIT',
        'Put the value back when the player leaves the area.',
        Boolean(value.revertOnExit),
        (checked) => {
          value.revertOnExit = checked;
          this.commit();
        },
      ));
    });

    const note = document.createElement('p');
    note.className = 'trigger-note';
    note.textContent = value.operation === 'add'
      ? `Adds to the current ${stat.label.toLowerCase()} each time the trigger fires. Negative numbers lower it.`
      : `Sets ${stat.label.toLowerCase()} when the player enters. Play mode resets it when you restart.`;
    container.appendChild(note);
  }

  renderObject(container, trigger) {
    const config = trigger.object;
    const targets = this.editor.placements.filter((item) => !item.isTrigger && !item.isEntryPoint && !item.isSpawn && item.root);
    const options = targets.map((item) => [item.id, item.name || this.editor.displayName(item)]);
    if (config.targetId && !options.some(([id]) => id === config.targetId)) {
      options.unshift([config.targetId, 'Missing object']);
    }
    const select = this.select(
      options.length ? options : [['', 'Nothing to activate']],
      config.targetId ?? '',
      (next) => {
        config.targetId = next || null;
        this.commit();
        this.render();
      },
    );
    container.appendChild(this.row('Target', select));
    container.appendChild(this.row('Operation', this.select(OBJECT_ACTIONS, config.operation, (next) => {
      config.operation = next;
      this.commit();
    })));

    this.customizeBlock(container, trigger, 'object', (body) => {
      body.appendChild(this.checkField(
        'RESTORE ON EXIT',
        'Put the object back the way it was when the player leaves.',
        Boolean(config.restoreOnExit),
        (checked) => {
          config.restoreOnExit = checked;
          this.commit();
        },
      ));
    });

    const note = document.createElement('p');
    note.className = 'trigger-note';
    note.textContent = 'Models and parts keep their saved visibility whenever play restarts.';
    container.appendChild(note);
  }

  /** PICKUP: an object to use and the sound it makes when the player uses it. */
  renderInteract(container, trigger) {
    const config = trigger.interact;
    const targets = this.editor.placements.filter((item) => item.root
      && !item.isTrigger && !item.isEntryPoint && !item.isSpawn && !item.isLight && !item.isSoundEmitter
      && (item.carryable || item.interactable || item.keyId || item.door));
    const options = targets.map((item) => [item.id, item.name || this.editor.displayName(item)]);
    if (config.targetId && !options.some(([id]) => id === config.targetId)) {
      options.unshift([config.targetId, 'Missing object']);
    }
    container.appendChild(this.row('Object', this.select(
      options.length ? options : [['', 'No pickable objects']],
      config.targetId ?? '',
      (next) => {
        config.targetId = next || null;
        this.commit();
        this.render();
      },
    )));

    const builtins = BUILTIN_SOUNDS.filter((entry) => entry.kind === 'sound');
    const sounds = [
      ...builtins.map((entry) => [entry.id, entry.label]),
      ...this.clips.map((clip) => [clip.id, `${clip.name} (imported)`]),
    ];
    if (!sounds.some(([id]) => id === config.clip)) {
      sounds.unshift([config.clip, `${config.name || 'Missing sound'} (missing)`]);
    }
    container.appendChild(this.row('Sound', this.select(sounds, config.clip, (value) => {
      config.clip = value;
      config.name = BUILTIN_SOUNDS.find((entry) => entry.id === value)?.label
        ?? this.clips.find((clip) => clip.id === value)?.name
        ?? 'Sound';
      this.commit();
      this.render();
    })));

    const test = document.createElement('button');
    test.type = 'button';
    test.className = 'material-btn';
    test.textContent = 'TEST';
    test.addEventListener('click', () => {
      this.editor.triggers?.audio?.playSound(config.clip, config.volume, config.pitch);
    });
    container.appendChild(test);

    this.customizeBlock(container, trigger, 'interact', (body) => {
      const volumeRow = document.createElement('label');
      volumeRow.className = 'trigger-field';
      const volumeLabel = document.createElement('span');
      volumeLabel.textContent = 'Volume';
      const volumeLine = document.createElement('div');
      volumeLine.className = 'trigger-range';
      const range = document.createElement('input');
      range.type = 'range';
      range.min = '0';
      range.max = '100';
      range.step = '5';
      range.value = String(Math.round((config.volume ?? 0.8) * 100));
      const readout = document.createElement('span');
      readout.className = 'trigger-range-value';
      readout.textContent = `${range.value}%`;
      range.addEventListener('input', () => {
        config.volume = Number(range.value) / 100;
        readout.textContent = `${range.value}%`;
        this.commit();
      });
      volumeLine.append(range, readout);
      volumeRow.append(volumeLabel, volumeLine);
      body.appendChild(volumeRow);
    });

    const note = document.createElement('p');
    note.className = 'trigger-note';
    note.textContent = 'The sound plays from the object the moment the player picks it up or uses it with E. The volume area itself is not used by this mode.';
    container.appendChild(note);
  }

  renderAnimation(container, trigger) {
    const config = trigger.animation;
    const animations = this.editor.animations;
    const targets = this.editor.placements.filter((item) => animations?.clipsFor?.(item)?.length);
    const options = targets.map((item) => [item.id, item.name || this.editor.displayName(item)]);
    if (config.targetId && !options.some(([id]) => id === config.targetId)) {
      options.unshift([config.targetId, 'Missing model']);
    }
    container.appendChild(this.row('Target', this.select(
      options.length ? options : [['', 'No animated model']],
      config.targetId ?? '',
      (next) => {
        config.targetId = next || null;
        const target = targets.find((item) => item.id === next);
        const clips = animations?.clipsFor?.(target) ?? [];
        config.clip = clips[0]?.name ?? null;
        this.commit();
        this.render();
      },
    )));

    const target = targets.find((item) => item.id === config.targetId);
    const clips = animations?.clipsFor?.(target) ?? [];
    const clipOptions = clips.map((clip) => [clip.name, clip.name]);
    if (config.clip && !clipOptions.some(([name]) => name === config.clip)) {
      clipOptions.unshift([config.clip, `${config.clip} (missing)`]);
    }
    container.appendChild(this.row('Clip', this.select(
      clipOptions.length ? clipOptions : [['', 'No clips in model']],
      config.clip ?? '',
      (next) => {
        config.clip = next || null;
        this.commit();
      },
    )));

    container.appendChild(this.row('Action', this.select(
      [['play', 'Start / restart'], ['stop', 'Stop']],
      config.action,
      (next) => {
        config.action = next;
        this.commit();
      },
    )));

    const tools = document.createElement('div');
    tools.className = 'trigger-inline';
    const selectButton = document.createElement('button');
    selectButton.type = 'button';
    selectButton.className = 'material-btn';
    selectButton.textContent = 'SELECT MODEL';
    selectButton.addEventListener('click', () => {
      if (target) this.editor.select(target);
    });
    const preview = document.createElement('button');
    preview.type = 'button';
    preview.className = 'material-btn';
    preview.textContent = 'PREVIEW';
    preview.addEventListener('click', () => {
      if (!target) return;
      if (config.action === 'stop') this.editor.animations?.stop(target, config.clip || null);
      else this.editor.animations?.play(target, config.clip || null, { restart: true });
    });
    tools.append(selectButton, preview);
    container.appendChild(tools);

    const note = document.createElement('p');
    note.className = 'trigger-note';
    note.textContent = clips.length
      ? `This model contains ${clips.length} animation clip${clips.length === 1 ? '' : 's'}. Play mode starts the clip when the player enters the volume.`
      : 'Import a GLB, GLTF or FBX that contains animation clips to use this trigger.';
    container.appendChild(note);
  }

  renderTeleport(container, trigger) {
    const config = trigger.teleport;
    const entries = this.editor.placements.filter((item) => item.isEntryPoint && item.root);
    const options = entries.map((item) => [item.id, item.name || 'Entry Point']);
    if (config.entryId && !options.some(([id]) => id === config.entryId)) {
      options.unshift([config.entryId, 'Missing entry point']);
    }
    container.appendChild(this.row('Entry point', this.select(
      options.length ? options : [['', 'No entry point']],
      config.entryId ?? '',
      (next) => {
        config.entryId = next || null;
        this.commit();
        this.render();
      },
    )));

    const tools = document.createElement('div');
    tools.className = 'trigger-inline';
    const addButton = document.createElement('button');
    addButton.type = 'button';
    addButton.className = 'material-btn';
    addButton.textContent = 'NEW ENTRY POINT';
    addButton.addEventListener('click', () => {
      const placement = this.current();
      if (!placement) return;
      config.entryId = this.editor.addEntryPointNear(placement).id;
      this.commit();
      this.render();
    });
    const showButton = document.createElement('button');
    showButton.type = 'button';
    showButton.className = 'material-btn';
    showButton.textContent = 'SELECT ENTRY POINT';
    showButton.addEventListener('click', () => {
      const entry = entries.find((item) => item.id === config.entryId);
      if (entry) this.editor.select(entry);
    });
    tools.append(addButton, showButton);
    container.appendChild(tools);

    const note = document.createElement('p');
    note.className = 'trigger-note';
    note.textContent = 'The green volume is the teleport area; the red entry point is where the player lands. Move either one with the Move tool.';
    container.appendChild(note);
  }

  renderScene(container, trigger) {
    const config = trigger.scene;

    // Point lights placed in the world can be switched off or blinked by the trigger.
    const lightTargets = this.editor.placements.filter((item) => item.isLight && item.root
      && (item.lightType ?? item.light?.type ?? 'point') !== 'spot');
    const lightOptions = lightTargets.map((item) => [item.id, item.name || this.editor.displayName(item)]);
    if (config.lightId && !lightOptions.some(([id]) => id === config.lightId)) {
      lightOptions.unshift([config.lightId, 'Missing light']);
    }
    container.appendChild(this.row('Point light', this.select(
      lightOptions.length ? lightOptions : [['', 'No point lights']],
      config.lightId ?? '',
      (next) => {
        config.lightId = next || null;
        if (config.lightId && config.lightAction === 'none') config.lightAction = 'off';
        this.commit();
        this.render();
      },
    )));

    container.appendChild(this.row('Light action', this.select(
      SCENE_LIGHT_ACTIONS.map((action) => [action.id, action.label]),
      config.lightAction,
      (next) => {
        config.lightAction = next;
        this.commit();
        this.render();
      },
    )));

    if (config.lightAction === 'blink') {
      const seconds = document.createElement('input');
      seconds.type = 'number';
      seconds.className = 'trigger-number';
      seconds.min = '0.5';
      seconds.max = '120';
      seconds.step = '0.5';
      seconds.value = String(config.blinkSeconds ?? 3);
      seconds.addEventListener('change', () => {
        config.blinkSeconds = clamp(Number(seconds.value) || 1, 0.5, 120);
        seconds.value = String(config.blinkSeconds);
        this.commit();
      });
      container.appendChild(this.row('Blink for (s)', seconds));
    }

    const applyPreset = config.applyPreset !== false;
    container.appendChild(this.checkField(
      'CHANGE LIGHTING',
      'Also fade the sky, sun and fog to the preset below.',
      applyPreset,
      (checked) => {
        config.applyPreset = checked;
        this.commit();
        this.render();
      },
    ));

    if (!applyPreset) {
      const note = document.createElement('p');
      note.className = 'trigger-note';
      note.textContent = 'Only the chosen point light changes. Turn CHANGE LIGHTING back on to switch the scene preset too.';
      container.appendChild(note);
      return;
    }

    const presets = Object.keys(LIGHTING_PRESETS).map((name) => [name, name]);
    const preset = LIGHTING_PRESETS[trigger.scene.preset] ?? LIGHTING_PRESETS.Day;
    const custom = trigger.scene.custom;

    container.appendChild(this.row('Lighting preset', this.select(presets, trigger.scene.preset, (next) => {
      trigger.scene.preset = next;
      trigger.scene.custom = null;
      this.previewLighting(trigger);
      this.commit();
      this.render();
    })));

    if (!custom) {
      const button = document.createElement('button');
      button.type = 'button';
      button.className = 'trigger-custom-toggle';
      button.textContent = '▸ CUSTOMIZE';
      button.addEventListener('click', () => {
        // Start from the preset's own values so it stays "Night", just editable.
        trigger.scene.custom = { ...preset };
        this.previewLighting(trigger);
        this.commit();
        this.render();
      });
      container.appendChild(button);

      const note = document.createElement('p');
      note.className = 'trigger-note';
      note.textContent = 'CUSTOMIZE copies this preset\'s values and lets you edit them. Presets update the Lighting service; the level restores its authored lighting when play ends.';
      container.appendChild(note);
      return;
    }

    const head = document.createElement('div');
    head.className = 'trigger-custom-head';
    const title = document.createElement('span');
    title.textContent = `CUSTOM ${trigger.scene.preset.toUpperCase()}`;
    const reset = document.createElement('button');
    reset.type = 'button';
    reset.className = 'trigger-custom-reset';
    reset.textContent = 'RESET TO PRESET';
    reset.addEventListener('click', () => {
      trigger.scene.custom = null;
      this.previewLighting(trigger);
      this.commit();
      this.render();
    });
    head.append(title, reset);
    container.appendChild(head);

    const grid = document.createElement('div');
    grid.className = 'trigger-custom-fields';
    for (const field of LIGHTING_CUSTOM_FIELDS) {
      const row = document.createElement('label');
      row.className = 'trigger-field trigger-custom-field';
      const key = document.createElement('span');
      key.textContent = field.label;
      const input = document.createElement('input');
      if (field.type === 'color') {
        input.type = 'color';
      } else {
        input.type = 'number';
        input.min = String(field.min);
        input.max = String(field.max);
        input.step = String(field.step);
      }
      input.value = custom[field.key] ?? preset[field.key] ?? '';
      const apply = () => {
        if (field.type === 'color') custom[field.key] = input.value;
        else custom[field.key] = clamp(Number(input.value) || 0, field.min, field.max);
        this.previewLighting(trigger);
        this.commit();
      };
      input.addEventListener(field.type === 'color' ? 'input' : 'change', apply);
      row.append(key, input);
      grid.appendChild(row);
    }
    container.appendChild(grid);

    const note = document.createElement('p');
    note.className = 'trigger-note';
    note.textContent = `These values start from ${trigger.scene.preset} and are saved on this trigger. RESET TO PRESET clears them.`;
    container.appendChild(note);
  }

  previewLighting(trigger) {
    const preset = LIGHTING_PRESETS[trigger.scene.preset] ?? LIGHTING_PRESETS.Day;
    this.previewedLighting = true;
    this.editor.applyLightingSettings({
      ...this.editor.serviceSettings.lighting,
      ...preset,
      ...(trigger.scene.custom ?? {}),
    });
  }

  customizeBlock(container, trigger, mode, build) {
    const wrap = document.createElement('div');
    wrap.className = 'trigger-custom';
    const open = this.openCustom === mode;
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'trigger-custom-toggle';
    button.textContent = open ? '▾ HIDE CUSTOMIZE' : '▸ CUSTOMIZE';
    button.addEventListener('click', () => {
      this.openCustom = open ? null : mode;
      this.render();
    });
    wrap.appendChild(button);
    if (open) {
      const body = document.createElement('div');
      body.className = 'trigger-custom-body';
      build(body);
      wrap.appendChild(body);
    }
    container.appendChild(wrap);
  }

  checkField(label, hint, checked, onChange) {
    const line = document.createElement('label');
    line.className = 'trigger-check trigger-check-plain';
    const box = document.createElement('input');
    box.type = 'checkbox';
    box.checked = checked;
    box.addEventListener('change', () => onChange(box.checked));
    const text = document.createElement('span');
    text.textContent = label;
    const small = document.createElement('small');
    small.textContent = hint;
    line.append(box, text, small);
    return line;
  }

  row(label, control) {
    const field = document.createElement('label');
    field.className = 'trigger-field';
    const key = document.createElement('span');
    key.textContent = label;
    field.append(key, control);
    return field;
  }

  select(options, value, onChange) {
    const select = document.createElement('select');
    for (const [id, label] of options) {
      const option = document.createElement('option');
      option.value = id;
      option.textContent = label;
      select.appendChild(option);
    }
    select.value = value;
    select.addEventListener('change', () => onChange(select.value));
    return select;
  }
}

function clamp(value, min, max) {
  return Math.min(max, Math.max(min, value));
}

function escapeHtml(value) {
  return String(value).replace(/[&<>"']/g, (char) => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
  }[char]));
}
