import { renderThumbnail } from '../assets/thumbnail.js';

const svg = (body) => `<svg viewBox="0 0 24 24" aria-hidden="true">${body}</svg>`;
const stroke = 'fill="none" stroke="currentColor" stroke-width="1.4" stroke-linejoin="round" stroke-linecap="round"';

const ICONS = {
  model: svg(`<path d="M12 3.2 20 12l-8 8.8L4 12z" fill="currentColor" fill-opacity=".16" stroke="currentColor" stroke-width="1.4" stroke-linejoin="round"/>`),
  image: svg(`<rect x="3.4" y="4.6" width="17.2" height="14.8" rx="1.6" ${stroke}/><circle cx="8.6" cy="9.4" r="1.6" ${stroke}/><path d="m4.6 17.6 5-5.2 3.4 3.4 3-2.6 3.4 4" ${stroke}/>`),
};

function formatBytes(bytes = 0) {
  if (!bytes) return '0 KB';
  const units = ['B', 'KB', 'MB', 'GB'];
  const index = Math.min(Math.floor(Math.log(bytes) / Math.log(1024)), units.length - 1);
  const value = bytes / 1024 ** index;
  return `${index === 0 ? value : value.toFixed(1)} ${units[index]}`;
}

function el(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text != null) node.textContent = text;
  return node;
}

/**
 * Asset inventory dock + import dialog.
 *
 * Drag a card into the viewport to place it, double-click to insert it in front
 * of the camera. Imports are deduplicated by content hash.
 */
export class AssetPanel {
  constructor({ library, factory, importer, onPlace, onAssetsReplaced, onAssetDeleted, countUses }) {
    this.library = library;
    this.factory = factory;
    this.importer = importer;
    this.onPlace = onPlace;
    this.onAssetsReplaced = onAssetsReplaced;
    this.onAssetDeleted = onAssetDeleted;
    this.countUses = countUses ?? (() => 0);
    this.filter = 'all';
    this.query = '';
    this.queue = [];
    this.replaceTargetId = null;
    /** Assets whose missing preview is being re-rendered this session. */
    this.thumbnailAttempts = new Set();

    this.element = document.createElement('aside');
    this.element.className = 'asset-dock';
    // On narrow windows the dock would cover the whole viewport on its own.
    // Start it collapsed there; the ASSETS ribbon button still opens it.
    this.userToggled = false;
    const narrow = typeof window !== 'undefined' && window.matchMedia('(max-width: 900px)');
    if (narrow?.matches) this.element.classList.add('collapsed');
    this.onViewportChange = (event) => {
      if (!this.userToggled) this.element.classList.toggle('collapsed', event.matches);
    };
    narrow?.addEventListener('change', this.onViewportChange);
    this.element.innerHTML = `
      <header class="panel-header">
        <span>ASSETS</span>
        <span class="asset-count">0</span>
      </header>
      <div class="asset-toolbar">
        <button class="asset-btn primary" data-asset-action="files">IMPORT FILES</button>
        <button class="asset-btn" data-asset-action="folder" title="Import a folder of exported meshes">FOLDER</button>
      </div>
      <div class="panel-toolbar">
        <input class="asset-search" type="text" placeholder="Search assets…" spellcheck="false">
      </div>
      <div class="asset-filters">
        <button class="asset-filter active" data-filter="all">ALL</button>
        <button class="asset-filter" data-filter="model">MODELS</button>
        <button class="asset-filter" data-filter="decal">DECALS</button>
      </div>
      <div class="asset-grid"></div>
      <div class="asset-empty">No assets yet.<br>Import .glb, .gltf, .fbx, .obj or images.</div>
      <div class="asset-dropzone">DROP FILES HERE TO IMPORT</div>
      <div class="asset-menu-host"></div>
    `;

    this.dialog = document.createElement('div');
    this.dialog.className = 'asset-dialog';
    this.dialog.hidden = true;
    this.dialog.innerHTML = `
      <div class="asset-dialog-card">
        <header class="panel-header">
          <span>IMPORT ASSETS</span>
          <button class="asset-dialog-close" type="button" title="Close">✕</button>
        </header>
        <div class="asset-dialog-drop">
          <span>Drop .glb / .gltf / .fbx / .obj / .mtl / textures / images here</span>
          <div class="asset-dialog-actions">
            <button class="asset-btn primary" data-asset-action="dialog-files">CHOOSE FILES</button>
            <button class="asset-btn" data-asset-action="dialog-folder">CHOOSE FOLDER</button>
          </div>
        </div>
        <div class="asset-queue"></div>
        <footer class="asset-dialog-footer">
          <span class="asset-dialog-status">No files selected</span>
          <button class="asset-dialog-commit" type="button" disabled>IMPORT</button>
        </footer>
      </div>
    `;

    this.fileInput = el('input');
    this.fileInput.type = 'file';
    this.fileInput.multiple = true;
    this.fileInput.accept = '.glb,.gltf,.fbx,.obj,.bin,.mtl,.png,.jpg,.jpeg,.webp,.gif,.ktx2';
    this.fileInput.className = 'asset-file-input';

    this.folderInput = el('input');
    this.folderInput.type = 'file';
    this.folderInput.multiple = true;
    this.folderInput.webkitdirectory = true;
    this.folderInput.className = 'asset-folder-input';

    this.replaceInput = el('input');
    this.replaceInput.type = 'file';
    this.replaceInput.multiple = true;
    this.replaceInput.className = 'asset-replace-input';

    this.element.append(this.fileInput, this.folderInput, this.replaceInput);
    this.collectRefs();
    this.bind();
    this.refresh();
  }

  mount(container) {
    container.append(this.element, this.dialog);
  }

  collectRefs() {
    this.grid = this.element.querySelector('.asset-grid');
    this.count = this.element.querySelector('.asset-count');
    this.search = this.element.querySelector('.asset-search');
    this.empty = this.element.querySelector('.asset-empty');
    this.dropzone = this.element.querySelector('.asset-dropzone');
    this.queueHost = this.dialog.querySelector('.asset-queue');
    this.status = this.dialog.querySelector('.asset-dialog-status');
    this.commitButton = this.dialog.querySelector('.asset-dialog-commit');
    this.dialogDrop = this.dialog.querySelector('.asset-dialog-drop');
  }

  bind() {
    this.element.addEventListener('click', (event) => this.handleClick(event));
    this.dialog.addEventListener('click', (event) => this.handleClick(event));

    this.search.addEventListener('input', () => {
      this.query = this.search.value.trim().toLowerCase();
      this.refresh();
    });

    this.element.querySelectorAll('.asset-filter').forEach((button) => {
      button.addEventListener('click', () => {
        this.filter = button.dataset.filter;
        this.element.querySelectorAll('.asset-filter').forEach((item) => {
          item.classList.toggle('active', item === button);
        });
        this.refresh();
      });
    });

    this.grid.addEventListener('dragstart', (event) => {
      const card = event.target.closest('.asset-card');
      if (!card) return;
      event.dataTransfer.setData('application/x-asset-id', card.dataset.assetId);
      event.dataTransfer.setData('text/plain', card.querySelector('.asset-name')?.textContent ?? '');
      event.dataTransfer.effectAllowed = 'copy';
    });

    this.grid.addEventListener('dblclick', (event) => {
      const card = event.target.closest('.asset-card');
      if (!card) return;
      const record = this.library.get(card.dataset.assetId);
      if (record) this.onPlace?.(record);
    });

    this.grid.addEventListener('contextmenu', (event) => {
      const card = event.target.closest('.asset-card');
      event.preventDefault();
      const record = card ? this.library.get(card.dataset.assetId) : null;
      this.openMenu(record, event.clientX, event.clientY);
    });

    this.fileInput.addEventListener('change', () => {
      if (this.fileInput.files?.length) this.openWithFiles(this.fileInput.files);
      this.fileInput.value = '';
    });
    this.folderInput.addEventListener('change', () => {
      if (this.folderInput.files?.length) this.openWithFiles(this.folderInput.files);
      this.folderInput.value = '';
    });
    this.replaceInput.addEventListener('change', () => {
      const files = this.replaceInput.files;
      this.replaceInput.value = '';
      if (files?.length && this.replaceTargetId) this.replaceAsset(this.replaceTargetId, files);
      this.replaceTargetId = null;
    });

    // The dock doubles as a drop target for exporting straight from Explorer/Finder.
    const setActive = (value) => this.dropzone.classList.toggle('active', value);
    this.dropzone.addEventListener('dragover', (event) => {
      event.preventDefault();
      event.dataTransfer.dropEffect = 'copy';
      setActive(true);
    });
    this.dropzone.addEventListener('dragleave', () => setActive(false));
    this.dropzone.addEventListener('drop', (event) => {
      event.preventDefault();
      setActive(false);
      if (event.dataTransfer.files?.length) this.openWithFiles(event.dataTransfer.files);
    });

    const setDialogActive = (value) => this.dialogDrop.classList.toggle('active', value);
    this.dialogDrop.addEventListener('dragover', (event) => {
      event.preventDefault();
      event.dataTransfer.dropEffect = 'copy';
      setDialogActive(true);
    });
    this.dialogDrop.addEventListener('dragleave', () => setDialogActive(false));
    this.dialogDrop.addEventListener('drop', (event) => {
      event.preventDefault();
      setDialogActive(false);
      if (event.dataTransfer.files?.length) this.processFiles(event.dataTransfer.files);
    });

    this.dialog.addEventListener('pointerdown', (event) => {
      if (event.target === this.dialog) this.closeDialog();
    });
    this.commitButton.addEventListener('click', () => this.commit());
    this.dialog.querySelector('.asset-dialog-close').addEventListener('click', () => this.closeDialog());

    this.library.onChange(() => this.refresh());

    // Dismiss the asset context menu like a native popup.
    document.addEventListener('pointerdown', (event) => {
      if (this.menu && !this.menu.contains(event.target)) this.closeMenu();
    });
  }

  handleClick(event) {
    const action = event.target.closest('[data-asset-action]')?.dataset.assetAction;
    if (action === 'files' || action === 'dialog-files') { this.openDialog(); this.fileInput.click(); return; }
    if (action === 'folder' || action === 'dialog-folder') { this.openDialog(); this.folderInput.click(); return; }
    if (action === 'toggle') { this.toggle(); return; }
  }

  toggle() {
    this.userToggled = true;
    this.element.classList.toggle('collapsed');
  }

  /* ------------------------------------------------------------------ */
  /* Inventory grid                                                      */
  /* ------------------------------------------------------------------ */

  refresh() {
    if (!this.grid) return;
    const items = this.library.all()
      .filter((record) => (this.filter === 'all' ? true : record.kind === this.filter))
      .filter((record) => !this.query || record.name.toLowerCase().includes(this.query))
      .sort((a, b) => (b.updatedAt ?? 0) - (a.updatedAt ?? 0));

    this.grid.replaceChildren(...items.map((record) => this.createCard(record)));
    this.count.textContent = String(this.library.all().length);
    this.empty.hidden = items.length > 0;
  }

  createCard(record) {
    const card = el('button', 'asset-card');
    card.type = 'button';
    card.draggable = true;
    card.dataset.assetId = record.id;
    card.title = `${record.name} · ${record.kind === 'decal' ? 'Image decal' : (record.format || 'model').toUpperCase()}\nDrag into the world to place`;

    const thumb = el('span', 'asset-thumb');
    this.fillThumb(thumb, record);

    const badge = el('span', 'asset-badge', record.kind === 'decal' ? 'DECAL' : (record.format || 'MODEL').toUpperCase());
    card.append(thumb, el('span', 'asset-name', record.name), badge);
    return card;
  }

  /** Shows the stored preview, or falls back to the icon and rebuilds it. */
  fillThumb(thumb, record) {
    const fallback = () => {
      thumb.innerHTML = record.kind === 'decal' ? ICONS.image : ICONS.model;
      void this.rebuildThumbnail(record, thumb);
    };
    if (!record.thumbnail) {
      fallback();
      return;
    }
    const image = el('img');
    image.alt = '';
    image.draggable = false;
    // A missing file behind a stored path would otherwise leave a broken tile.
    image.addEventListener('error', () => {
      image.remove();
      fallback();
    });
    image.src = record.thumbnail;
    thumb.appendChild(image);
  }

  /**
   * Imported assets normally arrive with a preview. Anything that does not (or
   * whose preview file went missing) gets one rendered from its stored files, and
   * the result is saved so the tile stays filled on the next load.
   */
  async rebuildThumbnail(record, thumb) {
    if (!this.factory?.getTemplate || this.thumbnailAttempts.has(record.id)) return;
    this.thumbnailAttempts.add(record.id);
    try {
      const template = await this.factory.getTemplate(record);
      const url = renderThumbnail(template.root);
      if (!url || !thumb.isConnected) return;
      const image = el('img');
      image.alt = '';
      image.draggable = false;
      image.src = url;
      thumb.replaceChildren(image);
      // Keep the original timestamp so rebuilding a preview never reorders the grid.
      await this.library.save({ ...record, thumbnail: url, updatedAt: record.updatedAt });
    } catch (error) {
      console.warn(`[Assets] Could not build a preview for "${record.name}"`, error);
    }
  }

  openMenu(record, clientX, clientY) {
    this.closeMenu();
    if (!record) return;
    const menu = el('div', 'explorer-menu asset-menu');
    const items = [
      ['Place in view', () => this.onPlace?.(record)],
      ['Rename…', () => this.renameAsset(record)],
      ['Replace files…', () => this.pickReplacement(record)],
      ['separator'],
      ['Delete', () => this.deleteAsset(record), 'danger'],
    ];
    for (const [label, handler, tone] of items) {
      if (label === 'separator') {
        menu.appendChild(el('div', 'menu-sep'));
        continue;
      }
      const button = el('button', tone === 'danger' ? 'menu-danger' : '', label);
      button.type = 'button';
      button.addEventListener('click', () => { this.closeMenu(); handler(); });
      menu.appendChild(button);
    }
    this.element.querySelector('.asset-menu-host').appendChild(menu);
    menu.style.left = `${Math.max(6, Math.min(clientX, window.innerWidth - 190))}px`;
    menu.style.top = `${Math.max(6, Math.min(clientY, window.innerHeight - 170))}px`;
    this.menu = menu;
  }

  closeMenu() {
    this.menu?.remove();
    this.menu = null;
  }

  renameAsset(record) {
    const next = window.prompt('Asset name', record.name);
    if (!next) return;
    const name = next.trim();
    if (!name || name === record.name) return;
    this.library.save({ ...record, name, updatedAt: Date.now() }).catch((error) => {
      console.error('[Assets] Rename failed', error);
    });
  }

  pickReplacement(record) {
    this.replaceTargetId = record.id;
    this.replaceInput.click();
  }

  async replaceAsset(recordId, fileList) {
    const existing = this.library.get(recordId);
    if (!existing) return;
    const group = this.importer.collect(fileList).find((item) => !item.error);
    if (!group) return;
    try {
      const prepared = await this.importer.prepare(group, {
        id: existing.id,
        name: existing.name,
        createdAt: existing.createdAt,
      });
      if (prepared.error) throw new Error(prepared.error);
      const record = { ...prepared.record, name: existing.name, updatedAt: Date.now() };
      await this.library.save(record);
      this.factory.invalidate(record.id);
      this.onAssetsReplaced?.(record.id);
      this.flash(`Replaced "${record.name}"`);
    } catch (error) {
      console.error('[Assets] Replace failed', error);
      window.alert(`Could not replace the asset:\n${error.message}`);
    }
  }

  async deleteAsset(record) {
    const uses = this.countUses(record.id);
    const warning = uses
      ? `"${record.name}" is used ${uses} time${uses === 1 ? '' : 's'} in the world. Deleting it also removes those parts. Continue?`
      : `Delete "${record.name}" from the inventory?`;
    if (!window.confirm(warning)) return;
    try {
      await this.library.remove(record.id);
      this.factory.invalidate(record.id);
      this.onAssetDeleted?.(record.id);
    } catch (error) {
      console.error('[Assets] Delete failed', error);
    }
  }

  flash(message) {
    if (!this.status) return;
    this.status.textContent = message;
  }

  /* ------------------------------------------------------------------ */
  /* Import dialog                                                       */
  /* ------------------------------------------------------------------ */

  openDialog() {
    if (!this.dialog.hidden) return;
    this.dialog.hidden = false;
    this.queue = [];
    this.renderQueue();
  }

  closeDialog() {
    this.dialog.hidden = true;
    this.queue = [];
    this.renderQueue();
  }

  openWithFiles(files) {
    this.openDialog();
    this.processFiles(files);
  }

  async processFiles(fileList) {
    this.queue = [];
    this.status.textContent = 'Reading files…';
    this.renderQueue();

    const groups = this.importer.collect(fileList);
    if (!groups.length) {
      this.status.textContent = 'No supported files found';
      return;
    }

    for (const group of groups) {
      if (group.error) {
        this.queue.push({ error: group.error });
        this.renderQueue();
        continue;
      }
      const row = { name: group.name, pending: true, resolution: 'add' };
      this.queue.push(row);
      this.renderQueue();
      try {
        const prepared = await this.importer.prepare(group);
        if (prepared.error) {
          row.error = prepared.error;
        } else {
          row.prepared = prepared;
          row.record = prepared.record;
          row.resolution = prepared.hashMatch
            ? 'skip'
            : prepared.nameMatch
              ? 'replace'
              : 'add';
        }
      } catch (error) {
        row.error = error instanceof Error ? error.message : String(error);
      }
      row.pending = false;
      this.renderQueue();
    }
    this.updateCommitState();
  }

  renderQueue() {
    this.queueHost.replaceChildren(...this.queue.map((row) => this.createRow(row)));
  }

  createRow(row) {
    const container = el('div', 'asset-row');
    if (row.error) {
      container.classList.add('error');
      container.append(el('span', 'asset-row-error', row.error));
      return container;
    }

    const thumb = el('div', 'asset-row-thumb');
    if (row.pending) {
      thumb.classList.add('loading');
    } else if (row.record?.thumbnail) {
      const image = el('img');
      image.src = row.record.thumbnail;
      image.alt = '';
      thumb.appendChild(image);
    } else {
      thumb.innerHTML = row.record?.kind === 'decal' ? ICONS.image : ICONS.model;
    }

    const body = el('div', 'asset-row-body');
    const nameInput = el('input', 'asset-row-name');
    nameInput.value = row.record?.name ?? row.name ?? '';
    nameInput.spellcheck = false;
    nameInput.disabled = row.pending || row.resolution !== 'add';
    nameInput.addEventListener('input', () => {
      if (row.record) row.record.name = nameInput.value.trim() || row.record.name;
    });
    body.appendChild(nameInput);

    const record = row.record;
    const meta = record
      ? `${record.kind === 'decal' ? 'Decal' : record.format.toUpperCase()} · ${record.files.length} file${record.files.length === 1 ? '' : 's'} · ${formatBytes(record.size)}`
      : row.pending ? 'Reading…' : '';
    body.appendChild(el('span', 'asset-row-meta', meta));

    if (row.resolution === 'skip') {
      body.appendChild(el('span', 'asset-row-note', 'Already in the inventory — skipped'));
    } else if (row.resolution === 'replace' && row.prepared?.nameMatch) {
      body.appendChild(el('span', 'asset-row-note', `Matches "${row.prepared.nameMatch.name}" — replaces it everywhere`));
    }

    container.append(thumb, body);

    if (record && !row.pending) {
      if (row.resolution === 'skip') {
        const skip = el('span', 'asset-row-tag', 'DUP');
        container.appendChild(skip);
      } else if (row.prepared?.nameMatch) {
        const select = el('select', 'asset-row-choice');
        for (const [value, label] of [['replace', 'Replace'], ['add', 'Keep both']]) {
          const option = el('option', '', label);
          option.value = value;
          if (row.resolution === value) option.selected = true;
          select.appendChild(option);
        }
        select.addEventListener('change', () => {
          row.resolution = select.value;
          nameInput.disabled = select.value !== 'add';
          this.updateCommitState();
        });
        container.appendChild(select);
      }
    }

    return container;
  }

  updateCommitState() {
    const ready = this.queue.filter((row) => row.record && row.resolution !== 'skip');
    this.commitButton.disabled = ready.length === 0;
    this.status.textContent = ready.length
      ? `${ready.length} asset${ready.length === 1 ? '' : 's'} ready to import`
      : 'Nothing to import';
  }

  async commit() {
    const rows = this.queue.filter((row) => row.record && row.resolution !== 'skip');
    if (!rows.length) return;
    this.commitButton.disabled = true;
    this.status.textContent = 'Saving…';

    const replaced = [];
    let saved = 0;
    for (const row of rows) {
      const record = { ...row.record, updatedAt: Date.now() };
      if (row.resolution === 'replace' && row.prepared?.nameMatch) {
        const existing = row.prepared.nameMatch;
        record.id = existing.id;
        record.name = existing.name;
        record.createdAt = existing.createdAt;
        replaced.push(existing.id);
      }
      try {
        await this.library.save(record);
        this.factory.invalidate(record.id);
        saved += 1;
      } catch (error) {
        console.error('[Assets] Could not save an imported asset', error);
      }
    }

    for (const id of replaced) this.onAssetsReplaced?.(id);
    this.closeDialog();
    this.flash(saved ? `Imported ${saved} asset${saved === 1 ? '' : 's'}` : 'Import failed');
  }
}
